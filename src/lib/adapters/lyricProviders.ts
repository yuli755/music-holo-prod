/**
 * 跨平台歌词来源
 * ------------------------------------------------------------------
 * 背景：产品此前只有网易云一个歌词来源。用户在 QQ / 酷狗 平台搜到的歌，
 * 如果网易云没有对应条目，就会出现「能播放但没有歌词」——这是最刺眼的缺失。
 *
 * 本模块提供 QQ 与酷狗两个额外来源，均用公开接口实现（已实测可用）：
 *
 *   QQ：u.y.qq.com musicu.fcg → PlayLyricInfo → data.lyric（base64）
 *       注意必须传搜索结果里的真实 songMID，假 ID 会返回 code 24001 空歌词。
 *   酷狗：krcs.kugou.com/search（拿 id + accesskey）
 *        → lyrics.kugou.com/download?fmt=lrc（base64 LRC）
 *
 * 设计约束：
 *   - 纯解析逻辑（解码、LRC 清洗）与网络分离，便于 Node 直跑测试；
 *   - 任一来源失败都返回 null，绝不抛出 —— 歌词是增强项，不能阻断播放；
 *   - 网络统一走 fetchRetry（App 内自动切 CapacitorHttp，绕过 CORS）。
 */

// 相对导入：本模块会被 Node 单测直接加载，@/ 别名在 Node 下无法解析
import { fetchRetry } from "../httpRetry.ts";

export interface LyricPayload {
  lyric: string;
  tlyric?: string;
  yrc?: string;
}

export type LyricProviderId = "qq" | "kugou";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

/* ============================ 纯解析（可测） ============================ */

/**
 * 解码 base64 歌词。
 *
 * 上游可能返回：
 *   - 标准 base64（QQ / 酷狗下载接口）
 *   - 已经解码好的纯文本（部分环境下接口直接给明文）
 * 两种都要能处理，且不能让非法 base64 把整个流程抛崩。
 *
 * 关键细节：`atob` 只产出 Latin-1 字节串，中文歌词会变成乱码
 * （「恋人」→「æäºº」）。必须再把字节按 UTF-8 还原。
 */
export function decodeLyricPayload(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  const text = raw.trim();
  // 明显是 LRC 明文（含时间标签）就直接返回
  if (/\[\d{2}:\d{2}[.:]\d{2,3}\]/.test(text)) return text;
  try {
    const binary = atob(text);
    // 解码结果必须是可读文本，否则说明原本就不是 base64
    if (/[\u0000-\u0008\u000e-\u001f]/.test(binary)) return text;
    return decodeUtf8(binary);
  } catch {
    return text;
  }
}

/**
 * Latin-1 字节串 → UTF-8 字符串。
 * 优先用 TextDecoder（浏览器 / Node 18+），环境不支持时退化为百分号解码。
 */
function decodeUtf8(binary: string): string {
  try {
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0) & 0xff);
    if (typeof TextDecoder !== "undefined") {
      return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    }
  } catch {
    /* 落到下面的兜底 */
  }
  try {
    return decodeURIComponent(
      binary
        .split("")
        .map((ch) => `%${`00${ch.charCodeAt(0).toString(16)}`.slice(-2)}`)
        .join("")
    );
  } catch {
    return binary;
  }
}

/**
 * 清洗 LRC：去掉纯元信息行、空行，保留时间标签行与多行文本。
 * 上游常常返回 `[by:xxx]`、`[offset:0]` 这类无用行，直接展示会显得脏。
 */
export function cleanLrc(lrc: string): string {
  if (!lrc) return "";
  const KEEP_META = /^\[(ar|ti|al|length):/i;
  const TIME_TAG = /\[\d{2}:\d{2}[.:]\d{2,3}\]/;
  const lines = lrc.replace(/\r\n?/g, "\n").split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (KEEP_META.test(trimmed) || TIME_TAG.test(trimmed)) kept.push(line);
  }
  return kept.join("\n");
}

/** 从 QQ 歌词响应中取原始 base64；结构不符合则返回空 */
export function pickQqLyric(response: any): string {
  const data = response?.req_1?.data ?? response?.data;
  if (!data) return "";
  // 主歌词优先，没有时退回翻译
  return typeof data.lyric === "string" ? data.lyric : "";
}

/** 从酷狗 search 响应中取首个候选（含 id 与 accesskey） */
export function pickKugouCandidate(response: any): { id: string; accesskey: string } | null {
  const candidates: any[] = response?.candidates ?? [];
  for (const item of candidates) {
    const id = String(item?.id ?? "").trim();
    const accesskey = String(item?.accesskey ?? "").trim();
    if (id && accesskey) return { id, accesskey };
  }
  return null;
}

/* ============================ 网络（失败即 null） ============================ */

async function getJsonSafe(url: string, headers: Record<string, string> = {}, timeoutMs = 9000): Promise<any> {
  try {
    const res = await fetchRetry(
      url,
      {
        headers: { "User-Agent": UA, ...headers },
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      },
      { attempts: 2, baseDelayMs: 200, label: "lyric-provider" }
    );
    if (!res.ok) return null;
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed || trimmed.startsWith("<")) return null;
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

/** QQ 歌词：需要真实 songMID */
export async function fetchQqLyric(songmid: string): Promise<LyricPayload | null> {
  const mid = String(songmid || "").trim();
  if (!mid) return null;
  const body = {
    req_1: {
      module: "music.musichallSong.PlayLyricInfo",
      method: "GetPlayLyricInfo",
      param: { songMID: mid, songID: 0 },
    },
  };
  const data = await getJsonSafe(
    `https://u.y.qq.com/cgi-bin/musicu.fcg?data=${encodeURIComponent(JSON.stringify(body))}`,
    { Referer: "https://y.qq.com/" }
  );
  const raw = pickQqLyric(data);
  if (!raw) return null;
  const lyric = cleanLrc(decodeLyricPayload(raw));
  if (!lyric) return null;
  const transRaw = (data?.req_1?.data ?? data?.data)?.trans;
  const tlyric = transRaw ? cleanLrc(decodeLyricPayload(transRaw)) : "";
  return { lyric, tlyric: tlyric || undefined };
}

/** 酷狗歌词：两步（search → download） */
export async function fetchKugouLyric(hash: string): Promise<LyricPayload | null> {
  const kgHash = String(hash || "").trim();
  if (!kgHash) return null;
  const search = await getJsonSafe(
    `https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&duration=&hash=${encodeURIComponent(kgHash)}`
  );
  const candidate = pickKugouCandidate(search);
  if (!candidate) return null;
  const download = await getJsonSafe(
    `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(candidate.id)}&accesskey=${encodeURIComponent(
      candidate.accesskey
    )}&fmt=lrc&charset=utf8`
  );
  const lyric = cleanLrc(decodeLyricPayload(download?.content));
  if (!lyric) return null;
  return { lyric };
}

/**
 * 按平台取歌词。
 * 目前只覆盖 QQ 与酷狗；网易云由调用方走自己的接口（含 yrc 逐字）。
 */
export async function fetchLyricFromProvider(
  provider: LyricProviderId,
  nativeId: string
): Promise<LyricPayload | null> {
  if (!nativeId) return null;
  return provider === "qq" ? fetchQqLyric(nativeId) : fetchKugouLyric(nativeId);
}
