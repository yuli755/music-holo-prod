/**
 * 曲目身份校验：确保“解析播放的歌”与“用户选中的歌”是同一首
 *
 * 1) ID ↔ 标题校验：用网易云官方 song/detail 查询该 ID 的真实曲名，
 *    与列表中显示的曲名比对。可拦截脏数据 / 历史记录中的错误 ID。
 * 2) 体积 ↔ 时长校验：拿到音频后按文件体积反推时长（CBR MP3），
 *    与曲目时长比对。可拦截音源返回了另一首歌的直链。
 */

// 相对导入：本模块会被 Node 单测直接加载，@/ 别名在 Node 下无法解析
import { fetchRetry } from "./httpRetry.ts";

export interface RealSongInfo {
  id: string;
  name: string;
  artist: string;
  duration: number;
}

export interface IdentityResult {
  status: "match" | "mismatch" | "unknown";
  real?: RealSongInfo;
  reason?: string;
}

const g = globalThis as unknown as { __holoIdentityCache?: Map<string, RealSongInfo | null> };
const cache: Map<string, RealSongInfo | null> = g.__holoIdentityCache ?? (g.__holoIdentityCache = new Map());

/** 去掉括号内容、标点与空白后的核心标题 */
export function coreTitle(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/[（(【\[].*?[）)】\]]/g, "")
    .replace(/[\s\-_–—·,，.。!！?？'"“”‘’:：;；/\\|《》<>~～]+/g, "")
    .trim();
}

export function titlesMatch(a: string, b: string): boolean {
  const x = coreTitle(a);
  const y = coreTitle(b);
  if (!x || !y) return true; // 无法比较时不误杀
  return x === y || x.includes(y) || y.includes(x);
}

export async function fetchNeteaseSongInfo(id: string): Promise<RealSongInfo | null> {
  if (cache.has(id)) return cache.get(id) ?? null;
  try {
    /**
     * 必须走 fetchRetry 而不是原生 fetch。
     *
     * 原因：App 内页面运行在 WebView 里，直接 fetch music.163.com 会被 CORS 拦截，
     * 请求静默失败 → 返回 null。而元数据补全（trackNormalize）依赖这里的回查，
     * 一旦失败，缺时长/缺歌手的曲目在 App 内永远补不上。
     * fetchRetry 在原生环境会自动切 CapacitorHttp 发请求，绕过 CORS 与防盗链。
     */
    const res = await fetchRetry(
      `https://music.163.com/api/song/detail?ids=%5B${encodeURIComponent(id)}%5D`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
          Referer: "https://music.163.com/",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      },
      { attempts: 2, baseDelayMs: 200, label: "identity" }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const s = json?.songs?.[0];
    const info: RealSongInfo | null = s
      ? {
          id: String(s.id),
          name: s.name,
          artist: (s.artists || s.ar || []).map((a: any) => a.name).join(" / "),
          duration: Math.round(Number(s.duration ?? s.dt ?? 0) / 1000),
        }
      : null;
    cache.set(id, info);
    return info;
  } catch {
    return null; // 网络失败：未知，不阻断播放
  }
}

/** 校验网易云 ID 与期望曲名是否一致 */
export async function verifyNeteaseIdentity(id: string, expectedName: string): Promise<IdentityResult> {
  const real = await fetchNeteaseSongInfo(id);
  if (!real) return { status: "unknown", reason: "无法查询该 ID 的官方曲目信息" };
  if (titlesMatch(real.name, expectedName)) return { status: "match", real };
  return {
    status: "mismatch",
    real,
    reason: `该 ID 在网易云实际对应「${real.name} - ${real.artist}」，与所选「${expectedName}」不符`,
  };
}

/**
 * 体积 ↔ 时长一致性（仅对 CBR MP3 有效；FLAC / 未知格式直接放行）
 * 按 96/128/192/320 kbps 分别反推时长，任一落在 ±35% 内即视为一致。
 */
export function sizeMatchesDuration(
  contentLength: number | undefined,
  url: string,
  expectedSec: number,
  contentType?: string
): { ok: boolean; estimate?: number; reason?: string } {
  if (!contentLength || contentLength < 50_000 || !expectedSec || expectedSec < 30) return { ok: true };
  const path = url.split("?")[0].toLowerCase();
  const isFlac = path.endsWith(".flac") || /flac/i.test(contentType || "");
  const isMp3 = path.endsWith(".mp3") || /mpeg/i.test(contentType || "");
  if (isFlac || !isMp3) return { ok: true };

  const estimates = [96, 128, 192, 320].map((kbps) => contentLength / (kbps * 125));
  const close = estimates.find((est) => Math.abs(est - expectedSec) / expectedSec <= 0.35);
  if (close) return { ok: true, estimate: Math.round(close) };
  const nearest = estimates.reduce((a, b) => (Math.abs(b - expectedSec) < Math.abs(a - expectedSec) ? b : a));
  return {
    ok: false,
    estimate: Math.round(nearest),
    reason: `音频时长约 ${Math.round(nearest)}s，与曲目时长 ${expectedSec}s 差距过大，疑似另一首歌`,
  };
}
