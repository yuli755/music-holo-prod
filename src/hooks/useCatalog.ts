"use client";

import { useCallback, useState } from "react";
import type { RawPlatformTrack } from "@/types/music";
import { PLATFORM_MAP, type PlatformId } from "@/lib/platforms";
import { catalogService, type ChartMeta } from "@/lib/services";
import type { AppError } from "@/lib/errors";
import { ERROR_CODE, toAppError } from "@/lib/errors";
import type { ViewKey } from "@/lib/constants";
import type { ArtistView } from "@/components/netease/ArtistHeader";
import type { ToastTone } from "./useToast";

export type SearchScope = "all" | PlatformId;

/**
 * 平台目录内核
 * 职责：榜单 / 搜索 / 歌手主页的数据获取与视图状态
 */
export function useCatalog(notify: (tone: ToastTone, text: string) => void) {
  const [view, setView] = useState<ViewKey>("discover");
  const [platform, setPlatform] = useState<PlatformId>("netease");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const [charts, setCharts] = useState<ChartMeta[]>([]);
  const [activeChartId, setActiveChartId] = useState<string | null>(null);
  const [listTracks, setListTracks] = useState<RawPlatformTrack[]>([]);

  const [keyword, setKeyword] = useState("");
  const [submittedKeyword, setSubmittedKeyword] = useState("");
  const [searchScope, setSearchScope] = useState<SearchScope>("all");
  const [searchCounts, setSearchCounts] = useState<Record<string, number>>({});
  const [searchErrors, setSearchErrors] = useState<Record<string, string>>({});
  /** 本次搜索结果中由本机缓存提供的平台（断网/弱网时用户需要知道数据不是实时的） */
  const [cachedPlatforms, setCachedPlatforms] = useState<string[]>([]);
  /** 当前榜单是否来自缓存 */
  const [chartCached, setChartCached] = useState(false);

  const [artist, setArtist] = useState<(ArtistView & { hotSongs: RawPlatformTrack[] }) | null>(null);
  /** 歌手页页签：热门歌曲 / 专辑曲目（albumId 非空表示正在看某张专辑） */
  const [artistTab, setArtistTabState] = useState<{ albumId: string | null }>({ albumId: null });
  const [albumTracks, setAlbumTracks] = useState<RawPlatformTrack[]>([]);
  const [albumLoading, setAlbumLoading] = useState(false);
  /** 专辑曲目加载失败原因（页面上可见并可重试，不能只靠 toast 一闪而过） */
  const [albumError, setAlbumError] = useState<string | null>(null);

  /** 拉取指定榜单曲目 */
  const fetchChartTracks = useCallback(async (p: PlatformId, chartId?: string | null) => {
    setIsLoading(true);
    setError(null);
    const res = await catalogService.chartTracks(p, chartId);
    setListTracks(res.data);
    setChartCached(!!res.cached);
    if (!res.ok) setError(res.error ?? null);
    setIsLoading(false);
  }, []);

  /** 加载平台榜单列表并打开首个榜单 */
  const loadCharts = useCallback(
    async (p: PlatformId) => {
      const meta = PLATFORM_MAP[p];
      if (!meta?.catalog) {
        setCharts([]);
        setActiveChartId(null);
        setListTracks([]);
        setError(
          toAppError(
            `${meta?.name ?? p} 暂未接入真实公开目录（接口需签名鉴权），该平台仍可作为音源解析平台使用`,
            ERROR_CODE.CATALOG_UNAVAILABLE
          )
        );
        return;
      }
      const res = await catalogService.charts(p);
      setCharts(res.data);
      const first = res.data[0]?.id ?? null;
      setActiveChartId(first);
      await fetchChartTracks(p, first);
    },
    [fetchChartTracks]
  );

  const selectChart = useCallback(
    (id: string) => {
      setActiveChartId(id);
      void fetchChartTracks(platform, id);
    },
    [platform, fetchChartTracks]
  );

  /** 跨平台聚合搜索 */
  const search = useCallback(
    async (kw: string, scope: SearchScope = "all") => {
      const q = kw.trim();
      if (!q) return;
      setSubmittedKeyword(q);
      setSearchScope(scope);
      setView("search");
      setIsLoading(true);
      setError(null);
      const res = await catalogService.search(q, scope);
      if (res.ok) {
        setListTracks(res.data.tracks);
        setSearchCounts(res.data.counts);
        setSearchErrors(res.data.errors);
        setCachedPlatforms(res.data.cachedPlatforms ?? []);
      } else {
        notify("err", res.error?.title ?? "搜索失败");
      }
      setIsLoading(false);
    },
    [notify]
  );

  /** 歌手主页 */
  const openArtist = useCallback(async (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setView("artist");
    setArtist(null);
    setArtistTabState({ albumId: null });
    setAlbumTracks([]);
    setAlbumError(null);
    setIsLoading(true);
    setError(null);
    const res = await catalogService.artist(clean);
    if (res.ok && res.data) {
      setArtist(res.data as ArtistView & { hotSongs: RawPlatformTrack[] });
    } else {
      setError(res.error ?? toAppError(`未找到歌手「${clean}」`));
    }
    setIsLoading(false);
  }, []);

  /** 歌手页切回「热门歌曲」页签 */
  const backFromAlbum = useCallback(() => {
    setArtistTabState({ albumId: null });
    setAlbumTracks([]);
    setAlbumError(null);
  }, []);

  /** 歌手页「专辑」页签：加载指定专辑的真实曲目 */
  const openAlbum = useCallback(
    async (albumId: string) => {
      setArtistTabState({ albumId });
      setAlbumLoading(true);
      setAlbumError(null);
      const res = await catalogService.albumTracks(albumId);
      if (res.ok) {
        setAlbumTracks(res.data);
        setAlbumError(null);
      } else {
        setAlbumTracks([]);
        // 失败原因同时给 toast 与页面内联状态：toast 一闪即逝，
        // 用户若当时没看到就无从判断「为什么专辑是空的」。
        const reason = res.error?.detail || res.error?.title || "专辑曲目加载失败";
        setAlbumError(reason);
        notify("err", reason);
      }
      setAlbumLoading(false);
    },
    [notify]
  );

  /** 专辑曲目重试：复用 openAlbum，失败后用户可在原地再试一次 */
  const retryAlbum = useCallback(() => {
    const albumId = artistTab.albumId;
    if (albumId) void openAlbum(albumId);
  }, [artistTab.albumId, openAlbum]);

  const changeView = useCallback(
    (v: ViewKey, onFavorites?: () => void, onHistory?: () => void) => {
      setView(v);
      setError(null);
      // 音乐库与发现音乐共用平台目录数据
      if (v === "discover" || v === "library") void loadCharts(platform);
      if (v === "favorites" || v === "me") onFavorites?.();
      if (v === "history" || v === "me") onHistory?.();
    },
    [loadCharts, platform]
  );

  const changePlatform = useCallback(
    (p: PlatformId) => {
      setPlatform(p);
      if (view === "discover" || view === "library" || view === "artist") {
        if (view !== "library") setView("discover");
        void loadCharts(p);
      }
      if (view === "search" && submittedKeyword) void search(submittedKeyword, p);
    },
    [view, submittedKeyword, loadCharts, search]
  );

  const changeSearchScope = useCallback(
    (scope: SearchScope) => {
      setSearchScope(scope);
      if (scope !== "all") setPlatform(scope);
      if (submittedKeyword) void search(submittedKeyword, scope);
    },
    [submittedKeyword, search]
  );

  return {
    view,
    setView,
    platform,
    isLoading,
    error,
    charts,
    activeChartId,
    listTracks,
    keyword,
    setKeyword,
    submittedKeyword,
    searchScope,
    searchCounts,
    searchErrors,
    cachedPlatforms,
    chartCached,
    artist,
    artistTab,
    albumTracks,
    albumLoading,
    albumError,
    loadCharts,
    selectChart,
    search,
    openArtist,
    openAlbum,
    retryAlbum,
    backFromAlbum,
    changeView,
    changePlatform,
    changeSearchScope,
  };
}
