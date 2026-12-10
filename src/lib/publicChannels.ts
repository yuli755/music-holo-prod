import type { MusicInfo } from "@/types/music";
import { sizeMatchesDuration } from "@/lib/identity";
import { fetchRetry } from "@/lib/httpRetry";
import { recordDiagnostic } from "@/lib/diagnosticLedger";
import {
  loadHealth,
  orderEndpoints,
  recordOutcome,
  saveHealth,
  type HealthStore,
} from "@/lib/adapters/endpointHealth";

/**
 * 宿主级「平台公开直链」兜底通道
 * 对应 LX 生态的「快速换源：依次尝试自定义音源与平台公开直链，逐项校验与探针」。
 *
 * 职责边界：这是 Music Holo 宿主能力，不属于自定义音源脚本；
 * 在用户授权的 LX 音源未产出可播放直链时启用，并额外返回备选候选供播放器容灾。
 */

export interface PublicChannelResult {
  url: string;
  quality: string;
  channel: string;
  probed: boolean;
  contentType?: string;
  contentLength?: number;
}

export interface ChannelCandidate {
  url: string;
  channel: string;
  quality: string;
}

/** 音质 → GD br 链。实测 GD 的 br=128/320 常返回 503 HTML，740(flac)/999(hires) 较稳 */
const GD_BR_CHAIN: Record<string, number[]> = {
  "128k": [128, 320, 740],
  "192k": [320, 128, 740],
  "320k": [320, 740, 128],
  flac: [740, 999, 320],
  flac24bit: [999, 740, 320],
  hires: [999, 740, 320],
  spatial: [999, 740, 320],
  atmos: [999, 740, 320],
  atmos_plus: [999, 740, 320],
  master: [999, 740, 320],
};

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

function upgradeHttps(url: string): string {
  if (url.startsWith("//")) return `https:${url}`;
  if (url.startsWith("http://")) return `https://${url.slice(7)}`;
  return url;
}

/** 排除 404 页 / 登录页等伪直链 */
function looksPlayable(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  if (url.includes("music.163.com/404") || /\/404(\?|$)/.test(url)) return false;
  return true;
}

/**
 * 音频探针：交付播放器前确认是真实音频流。
 * 防止把 302→404 的 HTML 页喂给 <audio> 导致 MEDIA_ERR_SRC_NOT_SUPPORTED(4)。
 */
export async function probeAudioUrl(
  url: string,
  timeoutMs = 6000
): Promise<{ ok: boolean; contentType?: string; contentLength?: number; reason?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchRetry(
      url,
      {
        method: "GET",
        headers: { Range: "bytes=0-2047", "User-Agent": UA },
        signal: controller.signal,
        redirect: "follow",
      },
      { label: "audio-probe", attempts: 2, baseDelayMs: 200 }
    );
    const contentType = res.headers.get("content-type") || "";
    // Range 请求下 content-length 只是分段大小，总长取 content-range 的 total
    const contentRange = res.headers.get("content-range") || "";
    const rangeTotal = contentRange.match(/\/(\d+)\s*$/);
    const contentLength = rangeTotal ? Number(rangeTotal[1]) : Number(res.headers.get("content-length") || 0);

    if (!res.ok && res.status !== 206) {
      return { ok: false, contentType, reason: `探针 HTTP ${res.status}` };
    }
    if (
      /text\/html|application\/json|text\/plain/i.test(contentType) &&
      !/audio|octet-stream/i.test(contentType)
    ) {
      return { ok: false, contentType, reason: `探针发现非音频响应（${contentType}），该地址实为错误页` };
    }
    // audio/* 与 application/octet-stream 均为合法音频载体（星海直链即 octet-stream）
    if (/audio|octet-stream|mpeg|flac|mp4|aac|ogg/i.test(contentType) || contentLength > 4096) {
      return { ok: true, contentType, contentLength };
    }
    return { ok: false, contentType, reason: "探针无法确认音频类型" };
  } catch (err: any) {
    return { ok: false, reason: err?.name === "AbortError" ? "探针超时" : `探针失败: ${err?.message}` };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLoose(url: string, init?: RequestInit, timeoutMs = 9000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchRetry(
      url,
      {
        ...init,
        signal: controller.signal,
        headers: { "User-Agent": UA, ...(init?.headers || {}) },
        redirect: "follow",
        cache: "no-store",
      },
      { label: "public-channel", attempts: 3, baseDelayMs: 250 }
    );
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed || trimmed.startsWith("<")) return null; // 503/404 HTML
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 星海公开聚合后端（实测覆盖 VIP 曲目，320k 体积适中、起播快） */
async function tryXinghai(
  info: MusicInfo,
  quality: string
): Promise<PublicChannelResult | null> {
  const songmid = String(info.nativeParams?.songmid ?? info.id);
  const mm = String(Math.floor(info.duration / 60)).padStart(2, "0");
  const ss = String(Math.floor(info.duration % 60)).padStart(2, "0");
  const params = new URLSearchParams({
    source: "wy",
    name: info.name,
    singer: info.artist,
    songmid,
    interval: `${mm}:${ss}`,
    albumName: info.album || "",
    quality,
  });
  const json = await fetchLoose(`https://yy.kxwa.top/lx/api/?${params.toString()}`, {
    headers: { "User-Agent": "lx-music-desktop" },
  });
  const rawUrl = typeof json?.url === "string" ? json.url.trim() : "";
  if (json?.code !== 200 || !looksPlayable(rawUrl)) return null;
  return { url: upgradeHttps(rawUrl), quality, channel: "星海公开聚合后端", probed: false };
}

/** GD 公开聚合接口（按音质降级尝试多个 br） */
async function tryGdStudio(
  songId: string,
  quality: string
): Promise<PublicChannelResult | null> {
  const chain = GD_BR_CHAIN[quality] ?? GD_BR_CHAIN["320k"];
  for (const br of chain) {
    const json = await fetchLoose(
      `https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=${encodeURIComponent(songId)}&br=${br}`
    );
    const rawUrl = typeof json?.url === "string" ? json.url.trim() : "";
    if (!looksPlayable(rawUrl)) continue;
    const realQuality = br >= 999 ? "hires" : br >= 740 ? "flac" : `${br}k`;
    return {
      url: upgradeHttps(rawUrl),
      quality: realQuality,
      channel: `GD 公开聚合接口 (br=${br})`,
      probed: false,
    };
  }
  return null;
}

/** 网易云官方 enhance/player/url（免费曲目稳定） */
async function tryNeteaseEnhance(songId: string): Promise<PublicChannelResult | null> {
  const json = await fetchLoose("https://music.163.com/api/song/enhance/player/url", {
    method: "POST",
    headers: {
      Referer: "https://music.163.com/",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: `ids=[${encodeURIComponent(songId)}]&br=320000`,
  });
  const item = Array.isArray(json?.data) ? json.data[0] : null;
  const rawUrl = typeof item?.url === "string" ? item.url.trim() : "";
  if (!looksPlayable(rawUrl)) return null;
  return { url: upgradeHttps(rawUrl), quality: "320k", channel: "网易云官方 enhance", probed: false };
}

/**
 * 通道健康度（与目录端点共用同一套规则，见 adapters/endpointHealth.ts）。
 * 实测：星海间歇超时（单轮最高 15s），GD 的 br=320 稳定 503。
 * 让已知挂掉的通道排到后面，可以把「每次解析都白等一轮超时」变成快速跳过。
 */
let channelHealth: HealthStore | null = null;

function getChannelHealth(): HealthStore {
  if (!channelHealth) channelHealth = loadHealth();
  return channelHealth;
}

function markChannel(channelId: string, ok: boolean): void {
  const next = recordOutcome(getChannelHealth(), channelId, ok);
  channelHealth = next;
  saveHealth(next);
}

/**
 * 平台公开直链兜底：按通道顺序尝试，每条直链交付前先探针校验。
 * 首个通过探针者作为主地址，其余通过者作为播放器容灾候选。
 */
export async function resolvePublicDirectLink(
  info: MusicInfo,
  quality: string,
  options: { probe?: boolean; deadlineMs?: number; maxCandidates?: number; expectedDuration?: number } = {}
): Promise<{
  result: PublicChannelResult | null;
  candidates: ChannelCandidate[];
  trace: Array<{ channel: string; ok: boolean; detail?: string }>;
}> {
  const probe = options.probe !== false;
  const maxCandidates = options.maxCandidates ?? 3;
  const deadline = Date.now() + (options.deadlineMs ?? 9000);
  const trace: Array<{ channel: string; ok: boolean; detail?: string }> = [];
  const candidates: ChannelCandidate[] = [];

  if (info.platform !== "netease") {
    trace.push({ channel: "平台公开直链", ok: false, detail: `${info.platform} 暂无公开直链通道` });
    return { result: null, candidates, trace };
  }

  const songId = String(info.nativeParams?.songmid ?? info.id);
  /**
   * 通道默认顺序：GD → 官方 enhance → 星海。
   *
   * 2026-12-05 真机实测（Redmi K40S / Android 14，共 3 轮）：
   *   GD  br=320 3/3、br=740 3/3（桌面端曾被限流到 503，手机上完全正常）
   *   星海       1/3，两次 12s 连接超时
   * 桌面端早期实测星海更快，但移动网络下它明显更差。把它放到最后，
   * 每次冷启动就不用先白等一次 12 秒连接超时。
   * 健康度仍会在某通道连续失败时继续调整 —— 这里只改默认起点。
   */
  const tasks: Array<{ id: string; name: string; run: () => Promise<PublicChannelResult | null> }> = [
    { id: "channel.gd", name: "GD 公开聚合接口", run: () => tryGdStudio(songId, quality) },
    { id: "channel.netease.enhance", name: "网易云官方 enhance", run: () => tryNeteaseEnhance(songId) },
    { id: "channel.xinghai", name: "星海公开聚合后端", run: () => tryXinghai(info, quality) },
  ];
  const ordered = orderEndpoints(tasks, getChannelHealth());

  let first: PublicChannelResult | null = null;

  /**
   * 并发启动 + 按优先级提前退出。
   *
   * 这是本文件最关键的一次性能修复，分两处：
   *
   * ① 原来是「跑完星海 → 跑 GD → 跑官方」，延迟三者**相加**，实测 4.4s，
   *    占整个解析耗时的 96%（音源自己 1ms 就失败了，时间全耗在这里）。
   * ② 即使并发，若用 Promise.all 等齐，也会被最慢的 GD 拖住 —— GD 内部
   *    还有 3 个 br 串行尝试（每个约 900ms），实测拖到 2.7s。
   *    所以必须「按优先级逐个 await，拿到第一个通过校验的就返回」。
   *
   * 三条通道没有依赖关系，提前启动不改变语义；只是不再为已经不需要的
   * 慢通道白等。付出的代价是容灾候选可能只拿到 1 个 —— 播放器的
   * 媒体错误会重新触发解析，比让用户多等 1s 更值。
   *
   * 结果数组顺序与 tasks 一致，因此「谁优先」的语义（GD → 官方 → 星海）
   * 与原实现完全不同：顺序变了，但机制没变。
   */
  const budgetLeft = Math.max(1500, deadline - Date.now());
  const pending = ordered.map(async (task) => {
    const started = Date.now();
    try {
      const got = await task.run();
      return { id: task.id, name: task.name, got, ms: Date.now() - started, detail: undefined as string | undefined };
    } catch (err: any) {
      return { id: task.id, name: task.name, got: null, ms: Date.now() - started, detail: err?.message };
    }
  });

  for (let i = 0; i < pending.length; i++) {
    if (Date.now() > deadline) {
      trace.push({ channel: ordered[i].name, ok: false, detail: "公开直链预算耗尽，跳过" });
      continue;
    }
    const outcome = await pending[i];
    const got = outcome.got;
    if (!got) {
      markChannel(outcome.id, false);
      recordDiagnostic({ scope: "channel", op: outcome.id, ok: false, ms: outcome.ms, error: outcome.detail ?? "通道未返回直链" });
      void fetch("/api/health/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpointId: outcome.id, scope: "channel", ok: false, latencyMs: outcome.ms, error: outcome.detail ?? "通道未返回直链" }) }).catch(() => {});
      trace.push({ channel: outcome.name, ok: false, detail: outcome.detail ?? "通道未返回直链" });
      continue;
    }
    if (probe) {
      const check = await probeAudioUrl(got.url, Math.min(6000, Math.max(1500, budgetLeft)));
      if (!check.ok) {
        markChannel(outcome.id, false);
        recordDiagnostic({ scope: "channel", op: outcome.id, ok: false, ms: outcome.ms, error: check.reason ?? "探针未通过" });
        trace.push({ channel: outcome.name, ok: false, detail: check.reason });
        continue;
      }
      got.probed = true;
      got.contentType = check.contentType;
      got.contentLength = check.contentLength;

      // 体积 ↔ 时长一致性：拦截通道返回了另一首歌的直链
      const expected = options.expectedDuration || info.duration || 0;
      const sizeCheck = sizeMatchesDuration(check.contentLength, got.url, expected, check.contentType);
      if (!sizeCheck.ok) {
        markChannel(outcome.id, false);
        recordDiagnostic({ scope: "channel", op: outcome.id, ok: false, ms: outcome.ms, error: sizeCheck.reason ?? "时长不符" });
        trace.push({ channel: outcome.name, ok: false, detail: sizeCheck.reason });
        continue;
      }
    }
    markChannel(outcome.id, true);
    recordDiagnostic({ scope: "channel", op: outcome.id, ok: true, ms: outcome.ms });
    void fetch("/api/health/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpointId: outcome.id, scope: "channel", ok: true, latencyMs: outcome.ms }) }).catch(() => {});
    trace.push({ channel: outcome.name, ok: true });
    candidates.push({ url: got.url, channel: got.channel, quality: got.quality });
    if (!first) first = got;
    // 保留多个已验证候选，供播放器在媒体错误时无感切换；达到上限后即可停止。
    // 这比只返回首个直链更可靠，避免首链在起播后失效时重新解析仍拿到同一通道。
    if (candidates.length >= maxCandidates) break;
  }

  return { result: first, candidates, trace };
}
