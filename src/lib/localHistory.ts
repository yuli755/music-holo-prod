import type { LocalHistoryTrack } from "./appLocalStore";

/** 与 Web 的「歌名 + 歌手」合并、周/月窗口和分页保持一致。 */
export function localHistoryPage(
  history: LocalHistoryTrack[],
  options: { page?: number; pageSize?: number; window?: "week" | "month"; top?: boolean } = {},
) {
  const page = Math.max(1, Math.floor(options.page || 1));
  const pageSize = Math.max(1, Math.min(500, Math.floor(options.pageSize || 50)));
  const since = Date.now() - (options.window === "month" ? 30 : 7) * 86400_000;
  const merged = new Map<string, { trackData: LocalHistoryTrack; playCount: number; playedAt: number }>();
  for (const track of history) {
    // 旧版记录没有日期，无法追溯确切窗口；保留可读性，后续新记录均带日期。
    const playedAt = Number(track.playedAt) || 0;
    if (playedAt && playedAt < since) continue;
    const artist = (track.artists || []).map(item => item.name).join("/");
    const key = `${track.name}|${artist}`.toLowerCase().replace(/\s+/g, "");
    const current = merged.get(key);
    const playCount = Math.max(1, Number(track.playCount) || 1);
    if (!current) merged.set(key, { trackData: track, playCount, playedAt });
    else {
      current.playCount += playCount;
      if (playedAt > current.playedAt) { current.playedAt = playedAt; current.trackData = track; }
    }
  }
  const all = [...merged.values()].sort((a, b) => options.top
    ? b.playCount - a.playCount || b.playedAt - a.playedAt
    : b.playedAt - a.playedAt);
  const offset = options.top ? 0 : (page - 1) * pageSize;
  return {
    rows: all.slice(offset, offset + pageSize), page: options.top ? 1 : page, pageSize,
    total: all.length, totalPages: options.top ? 1 : Math.max(1, Math.ceil(all.length / pageSize)),
    totalPlays: all.reduce((sum, item) => sum + item.playCount, 0),
  };
}
