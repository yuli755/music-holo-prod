"use client";

import { useCallback, useMemo, useState } from "react";
import type { RawPlatformTrack } from "@/types/music";
import { trackKey, type PlatformId } from "@/lib/platforms";
import { libraryService, type FavoritePlaylistRow } from "@/lib/services";
import { HISTORY_MODE, HISTORY_WINDOW, LIMIT, ME_TAB, MESSAGE, type HistoryMode, type HistoryWindow } from "@/lib/constants";
import { ERROR_CODE, type AppError } from "@/lib/errors";
import type { ToastTone } from "./useToast";

/**
 * 「同一首歌」的身份键：歌名 + 歌手（不含平台与曲目 ID）。
 * 与后端 /api/user 的 songIdentity 保持同一口径：同一首歌从不同渠道
 * （网易 / QQ / 酷狗 / 不同音源脚本）播放时，前端展示仍需合并为一条。
 */
function songKey(t: RawPlatformTrack): string {
  const name = (t.name ?? "").toLowerCase().replace(/\s+/g, "");
  const artist = (t.artists ?? []).map((a) => a?.name ?? "").join("/").toLowerCase().replace(/\s+/g, "");
  return `${name}|${artist}`;
}


/** 兼容历史数据：RawPlatformTrack 或旧版 MusicInfo 结构 */
function normalizeRow(row: unknown): RawPlatformTrack | null {
  const r = row as ({ trackData?: Record<string, unknown>; platform?: string } & Partial<RawPlatformTrack>) | null;
  // App-internal storage returns RawPlatformTrack directly; the server returns {trackData,...} rows.
  const t = r?.trackData ?? (r?.id ? (r as unknown as Record<string, unknown>) : null);
  if (!t || !t.id) return null;
  if (Array.isArray(t.artists)) return t as unknown as RawPlatformTrack;
  return {
    id: String(t.id),
    platformId: (t.platform || r?.platform) as PlatformId,
    name: (t.name as string) ?? "未知曲目",
    artists: [{ name: (t.artist as string) || "未知歌手" }],
    album: { name: (t.album as string) || "", picUrl: t.picUrl as string },
    duration: t.duration as number,
    picUrl: t.picUrl as string,
    nativeParams: (t.nativeParams as Record<string, unknown>) || {},
  } as RawPlatformTrack;
}

/**
 * 流水/统计行 → 统一曲目。
 * keepDuplicate：时间线模式下同一首歌可以合法出现多次（不同时段各听一遍），
 * 去重会隐藏这个事实；最爱听模式按曲目唯一，天然无重复。
 */
function rowsToTracks(rows: unknown[], keepDuplicate = false): RawPlatformTrack[] {
  const seen = new Set<string>();
  const out: RawPlatformTrack[] = [];
  for (const row of rows) {
    const t = normalizeRow(row);
    if (!t) continue;
    const key = trackKey(t.platformId, t.id);
    if (!keepDuplicate && seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** 我的音乐：收藏与播放历史 */
export function useLibrary(
  notify: (tone: ToastTone, text: string) => void,
  /** 后端 401 AUTH_REQUIRED 时的引导动作（打开登录弹窗）；缺省只提示 */
  onAuthRequired?: () => void
) {
  const [favorites, setFavorites] = useState<RawPlatformTrack[]>([]);
  /** 最近播放（时间线）：同一首歌可多次出现，附带每条的合并播放次数 */
  const [history, setHistory] = useState<RawPlatformTrack[]>([]);
  /** 最爱听（累计播放次数排行） */
  const [topTracks, setTopTracks] = useState<RawPlatformTrack[]>([]);
  const [historyMode, setHistoryMode] = useState<HistoryMode>(HISTORY_MODE.recent);
  /** 统计窗口：最近一周 / 最近一月（两个视图共用） */
  const [historyWindow, setHistoryWindow] = useState<HistoryWindow>(HISTORY_WINDOW.week);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyTotalPlays, setHistoryTotalPlays] = useState(0);

  const favKeys = useMemo(
    () => new Set(favorites.map((t) => trackKey(t.platformId, t.id))),
    [favorites]
  );

  const loadFavorites = useCallback(async () => {
    const res = await libraryService.favorites();
    if (res.ok) setFavorites(rowsToTracks(res.data));
    else if (res.error?.code === ERROR_CODE.AUTH_REQUIRED) setFavorites([]);
  }, []);

  /** 拉取最近播放 / 听歌排行。
   *  统计口径由 historyWindow 决定（最近一周 / 最近一月），
   *  服务端已按「歌名 + 歌手」把跨音源播放的同一首歌合并为一条。
   *  page 省略时沿用当前页码（供播放/清空后的静默刷新使用）。
   */
  const loadHistory = useCallback(
    async (
      mode: HistoryMode = HISTORY_MODE.recent,
      page?: number,
      win: HistoryWindow = HISTORY_WINDOW.week
    ) => {
      const targetPage = Math.max(1, page ?? 1);
      const res =
        mode === HISTORY_MODE.top
          ? await libraryService.historyTop(LIMIT.topTracksLimit, win)
          : await libraryService.history(targetPage, LIMIT.mePageSize, win);
      if (!res.ok) {
        if (res.error?.code === ERROR_CODE.AUTH_REQUIRED) {
          setHistory([]); setTopTracks([]); setHistoryTotal(0); setHistoryTotalPlays(0); setHistoryTotalPages(1); setHistoryPage(1);
        }
        return;
      }
      const rowsWithMeta = res.data.rows as Array<{ playCount?: number }>;

      // 把窗口内的播放次数挂到曲目对象上，TrackList 复用同一份数据即可展示徽标。
      // 服务端已按「同一首歌」合并，这里的 key 同样不带平台概念：同名同歌手即同一首。
      const withCount = (keep: boolean) => {
        const tracks = rowsToTracks(rowsWithMeta, keep);
        const counts = new Map<string, number>();
        for (const row of rowsWithMeta) {
          const t = normalizeRow(row);
          if (!t) continue;
          const key = songKey(t);
          const n = Number(row.playCount ?? 1) || 1;
          counts.set(key, Math.max(counts.get(key) ?? 0, n));
        }
        return tracks.map((t) => ({ ...t, playCount: counts.get(songKey(t)) ?? 1 }));
      };

      if (mode === HISTORY_MODE.top) {
        setTopTracks(withCount(false));
        setHistoryTotal(res.data.total);
        setHistoryTotalPlays(res.data.totalPlays);
        return;
      }
      // 时间线不再保留重复：同一首歌在窗口内只出现一次（播放次数用徽标表达）
      setHistory(withCount(false));
      setHistoryPage(res.data.page);
      setHistoryTotal(res.data.total);
      setHistoryTotalPages(res.data.totalPages);
      setHistoryTotalPlays(res.data.totalPlays);
    },
    []
  );

  /** 切换「最近播放 / 听歌排行」；两个视图共用同一个时间窗口 */
  const switchHistoryMode = useCallback(
    async (mode: HistoryMode) => {
      if (mode === historyMode) return;
      setHistoryMode(mode);
      const target = mode === HISTORY_MODE.recent ? 1 : historyPage;
      if (mode === HISTORY_MODE.recent) setHistoryPage(1);
      await loadHistory(mode, target, historyWindow);
    },
    [historyMode, historyPage, historyWindow, loadHistory]
  );

  /** 切换统计窗口（最近一周 / 最近一月）：两个视图一起生效 */
  const switchHistoryWindow = useCallback(
    async (win: HistoryWindow) => {
      if (win === historyWindow) return;
      setHistoryWindow(win);
      setHistoryPage(1);
      await loadHistory(historyMode, 1, win);
    },
    [historyWindow, historyMode, loadHistory]
  );

  /** 翻页（仅最近播放视图生效） */
  const goHistoryPage = useCallback(
    async (page: number) => {
      await loadHistory(HISTORY_MODE.recent, page, historyWindow);
    },
    [loadHistory, historyWindow]
  );

  /**
   * 播放刚落库时的就地更新（不整页重拉）：
   * - merged=true：窗口内该曲目次数被累加，更新徽标并把它移到最前
   * - merged=false：新流水；若这首歌已在列表中则只补次数，否则插到最前并让总数 +1
   * 与服务端同一口径：判定「同一首歌」只认歌名 + 歌手，不带平台与曲目 ID，
   * 因此同一首歌换个渠道播放不会在时间线里多出一条重复项。
   */
  const applyPlayRecord = useCallback(
    ({ track, merged, playCount }: { track: RawPlatformTrack; merged: boolean; playCount: number }) => {
      // 以「歌名 + 歌手」为身份；平台/ID 只作为同名不同歌时的补充判定
      const identity = songKey(track);
      const sameSong = (t: RawPlatformTrack) =>
        songKey(t) === identity || trackKey(t.platformId, t.id) === trackKey(track.platformId, track.id);

      // 列表已按「同一首歌只占一条」展示：这首歌已经在列表里时，
      // 即便产生新流水行也不该让总数再 +1（否则徽标与总数会对不上）
      const alreadyListed = history.some(sameSong);
      if (!merged && !alreadyListed) setHistoryTotal((n) => n + 1);
      setHistory((prev) => {
        const withCount = { ...track, playCount };
        if (merged) {
          const idx = prev.findIndex(sameSong);
          if (idx >= 0) {
            const next = prev.slice();
            next.splice(idx, 1);
            return [withCount, ...next];
          }
        }
        const existed = prev.some(sameSong);
        if (existed && !merged) {
          // 已在列表中：保持相对顺序，只补充次数信息
          return prev.map((t) => (sameSong(t) ? withCount : t));
        }
        return [withCount, ...prev];
      });
      setHistoryTotalPages((pages) => Math.max(1, pages));
    },
    [history]
  );

  /** 失败结果的统一处置：AUTH_REQUIRED 引导登录（返回 true 表示已接管），其余弹错 */
  const handleAuthAware = useCallback(
    (error: AppError | undefined, fallback: string): boolean => {
      if (error?.code === ERROR_CODE.AUTH_REQUIRED) {
        notify("info", error.title || "需要登录后使用");
        onAuthRequired?.();
        return true;
      }
      notify("err", error?.title ?? fallback);
      return false;
    },
    [notify, onAuthRequired]
  );

  const toggleFavorite = useCallback(
    async (track: RawPlatformTrack | null) => {
      if (!track) return;
      const res = await libraryService.toggleFavorite(track);
      if (!res.ok) {
        handleAuthAware(res.error, "收藏操作失败");
        return;
      }
      notify("ok", res.data?.favorited ? MESSAGE.favAdded : MESSAGE.favRemoved);
      await loadFavorites();
    },
    [notify, loadFavorites, handleAuthAware]
  );

  const clearHistory = useCallback(async () => {
    const result = await libraryService.clearHistory();
    if (!result.ok) { handleAuthAware(result.error, "清空历史失败"); return; }
    setHistory([]);
    setTopTracks([]);
    setHistoryPage(1);
    setHistoryTotal(0);
    setHistoryTotalPages(1);
    setHistoryTotalPlays(0);
    notify("ok", MESSAGE.historyCleared);
  }, [notify, handleAuthAware]);

  /** 批量删除历史记录（多选删除）：成功后按当前窗口/模式刷新列表与统计 */
  const removeHistory = useCallback(
    async (tracks: RawPlatformTrack[]) => {
      if (!tracks.length) return { ok: false, error: undefined };
      const result = await libraryService.removeHistory(tracks);
      if (!result.ok) { handleAuthAware(result.error, "删除历史记录失败"); return result; }
      // 删除后复用现有加载口径刷新，保证计数与列表一致
      await loadHistory(historyMode, historyMode === HISTORY_MODE.top ? historyPage : historyPage, historyWindow);
      const removed = result.data?.removed ?? 0;
      notify("ok", removed > 0 ? `已删除 ${removed} 条历史记录` : "所选曲目不在历史记录中");
      return result;
    },
    [handleAuthAware, historyMode, historyPage, historyWindow, loadHistory, notify]
  );

  /** 返回歌单数量，供侧栏计数展示 */
  const loadPlaylists = useCallback(async (): Promise<number> => {
    return libraryService.playlistCount();
  }, []);

  /* ============ 收藏的榜单歌单（P2） ============ */
  const [favPlaylists, setFavPlaylists] = useState<FavoritePlaylistRow[]>([]);

  const loadFavoritePlaylists = useCallback(async () => {
    const res = await libraryService.favoritePlaylists();
    if (res.ok) setFavPlaylists(res.data);
    else if (res.error?.code === ERROR_CODE.AUTH_REQUIRED) setFavPlaylists([]);
  }, []);

  const favPlaylistIds = useMemo(
    () => new Set(favPlaylists.map((p) => p.sourceId)),
    [favPlaylists]
  );

  const toggleFavoritePlaylist = useCallback(
    async (chart: { sourceId: string; name: string; cover?: string | null; description?: string | null; updateFreq?: string | null }) => {
      const res = await libraryService.toggleFavoritePlaylist({ platform: "netease", ...chart });
      if (!res.ok) {
        handleAuthAware(res.error, "歌单收藏失败");
        return;
      }
      notify("ok", res.data?.favorited ? `已收藏《${chart.name}》` : `已取消收藏《${chart.name}》`);
      await loadFavoritePlaylists();
    },
    [notify, loadFavoritePlaylists, handleAuthAware]
  );

  return {
    favorites,
    history,
    topTracks,
    historyMode,
    historyWindow,
    historyPage,
    historyTotal,
    historyTotalPages,
    historyTotalPlays,
    favKeys,
    favPlaylists,
    favPlaylistIds,
    loadFavorites,
    loadHistory,
    switchHistoryMode,
    switchHistoryWindow,
    goHistoryPage,
    applyPlayRecord,
    loadPlaylists,
    loadFavoritePlaylists,
    toggleFavorite,
    toggleFavoritePlaylist,
    clearHistory,
    removeHistory,
  };
}
