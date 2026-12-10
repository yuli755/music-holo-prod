/**
 * 曲目元数据审计与补全
 * ------------------------------------------------------------------
 * 背景：解析层的每个通道都依赖曲目的完整元数据 ——
 *   - 跨平台换源要歌手 + 时长来打分；
 *   - 体积↔时长一致性校验要时长；
 *   - LX 音源要平台原生 ID（songmid / hash / rid）。
 * 搜索结果缺字段时，直接进入解析会得到「看起来在转圈、最后失败」。
 *
 * 做法：
 *   1. auditTrack 给出「缺什么」；
 *   2. backfillTrack 只对能补的平台（网易云有 song/detail）回查，
 *      并且只补空字段，绝不覆盖已有值；
 *   3. ensurePlayableTrack 把两步串起来，供播放链路调用一次。
 *
 * 纯函数为主，回查函数可注入，便于 Node 直跑测试。
 */

import type { RawPlatformTrack } from "@/types/music";

export type AuditField = "name" | "artist" | "duration" | "nativeId";

export interface TrackAudit {
  ok: boolean;
  missing: AuditField[];
}

const REQUIRED_NATIVE_KEYS: Record<string, string[]> = {
  netease: ["songmid"],
  qq: ["songmid"],
  kugou: ["hash"],
  kuwo: ["rid", "songmid"],
  migu: ["copyrightId"],
  bilibili: ["bvid"],
  qs: ["songmid"],
};

/** 该平台是否有可用于解析的原生 ID（nativeParams 或顶层 id 兜底） */
export function hasNativeId(track: RawPlatformTrack): boolean {
  const keys = REQUIRED_NATIVE_KEYS[track.platformId] ?? [];
  const params = track.nativeParams ?? {};
  if (keys.some((key) => String(params[key] ?? "").trim())) return true;
  // 顶层 id 是最后兜底：Netease/Kuwo 的 id 本身就是原生 ID
  return Boolean(String(track.id ?? "").trim());
}

export function auditTrack(track: RawPlatformTrack | null | undefined): TrackAudit {
  const missing: AuditField[] = [];
  if (!track || !String(track.name ?? "").trim()) missing.push("name");
  if (!track || !(track.artists ?? []).some((a) => String(a?.name ?? "").trim())) missing.push("artist");
  if (!track || !(Number(track.duration) > 0)) missing.push("duration");
  if (!track || !hasNativeId(track)) missing.push("nativeId");
  return { ok: missing.length === 0, missing };
}

/**
 * 只补空字段的合并。
 * 为什么不用 Object.assign：搜索结果里的空字符串 / 0 会把补全回来的真值覆盖掉。
 */
export function mergeTrack(
  base: RawPlatformTrack,
  patch: Partial<RawPlatformTrack>
): RawPlatformTrack {
  const artists = (base.artists ?? []).some((a) => String(a?.name ?? "").trim())
    ? base.artists
    : patch.artists ?? base.artists;
  return {
    ...base,
    name: String(base.name ?? "").trim() ? base.name : patch.name ?? base.name,
    artists,
    album: base.album?.name
      ? base.album
      : patch.album ?? base.album,
    duration: Number(base.duration) > 0 ? base.duration : patch.duration ?? base.duration,
    picUrl: base.picUrl || patch.picUrl,
    nativeParams: { ...(patch.nativeParams ?? {}), ...(base.nativeParams ?? {}) },
  };
}

export interface BackfillPatch {
  name?: string;
  artist?: string;
  duration?: number;
  album?: string;
  picUrl?: string;
}

/** 提供给 backfillTrack 的回查函数签名 */
export type DetailFetcher = (track: RawPlatformTrack) => Promise<BackfillPatch | null>;

/** 默认回查：只有网易云有可用的公开详情接口 */
export const defaultDetailFetcher: DetailFetcher = async (track) => {
  if (track.platformId !== "netease") return null;
  const id = String(track.nativeParams?.songmid ?? track.id ?? "");
  if (!id) return null;
  try {
    const { fetchNeteaseSongInfo } = await import("@/lib/identity");
    const info = await fetchNeteaseSongInfo(id);
    if (!info) return null;
    return { name: info.name, artist: info.artist, duration: info.duration };
  } catch {
    return null;
  }
};

/**
 * 回查并补全。
 * 只在审计不通过时才发起请求；回查失败不抛错（解析流程继续，由调用方按剩余信息尝试）。
 */
export async function backfillTrack(
  track: RawPlatformTrack,
  fetcher: DetailFetcher = defaultDetailFetcher
): Promise<{ track: RawPlatformTrack; patched: boolean; audit: TrackAudit }> {
  const before = auditTrack(track);
  if (before.ok) return { track, patched: false, audit: before };

  let patch: BackfillPatch | null = null;
  try {
    patch = await fetcher(track);
  } catch {
    patch = null;
  }
  if (!patch) return { track, patched: false, audit: before };

  const merged = mergeTrack(track, {
    name: patch.name,
    artists: patch.artist
      ? patch.artist
          .split(/\s*[/、,，&]\s*/)
          .map((name) => ({ name }))
          .filter((a) => a.name)
      : undefined,
    duration: patch.duration,
    album: patch.album ? { id: track.album?.id ?? "", name: patch.album, picUrl: patch.picUrl } : undefined,
    picUrl: patch.picUrl,
  });

  return { track: merged, patched: true, audit: auditTrack(merged) };
}

/** 播放链路入口：一次调用完成审计 + 必要时补全 */
export async function ensurePlayableTrack(
  track: RawPlatformTrack,
  fetcher: DetailFetcher = defaultDetailFetcher
): Promise<{ track: RawPlatformTrack; audit: TrackAudit }> {
  const result = await backfillTrack(track, fetcher);
  return { track: result.track, audit: result.audit };
}
