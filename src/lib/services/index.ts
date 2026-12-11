/**
 * Music Holo · 服务层（Service Layer）
 * ------------------------------------------------------------------
 * 所有后端调用的唯一出口。组件/Hook 禁止直接 fetch，
 * 统一在此做：路由字典化、超时控制、响应校验、错误规范化。
 */

import { API, HISTORY_WINDOW, LIMIT, type HistoryWindow } from "@/lib/constants";
import { Capacitor } from "@capacitor/core";
import { CATALOG_PLATFORMS, PLATFORM_ADAPTERS, type SquarePlaylist, type SquareArtist } from "@/lib/adapters";
import { appLocalStore } from "@/lib/appLocalStore";
import { localHistoryPage } from "@/lib/localHistory";
import { cacheKey, readCached, writeCached, clearCatalogCache } from "@/lib/catalogCache";
import { resolveCacheKey, loadResolveCached, saveResolveCached } from "@/lib/resolveCache";
import { builtinAppSource, normalizeAppSources, pickActiveSourceCode } from "@/lib/appSources";
import { fetchLyricFromProvider } from "@/lib/adapters/lyricProviders";
import { fetchKugouArtist, fetchKugouAlbumTracks } from "@/lib/adapters/kugouArtist";
import { normalizeTitle } from "@/lib/matchScore";
import { sharedInflight } from "@/lib/inflight";
import { recordDiagnostic } from "@/lib/diagnosticLedger";
import { resolvePublicDirectLink, probeAudioUrl } from "@/lib/publicChannels";
import { sizeMatchesDuration } from "@/lib/identity";
import { resolveWithClientLx, disposeAllClientLxScripts } from "@/lib/clientLxHost";
import { parseScriptMeta } from "@/lib/scriptMeta";
import { resolveNeteasePlaylistId, fetchNeteasePlaylistMeta, fetchNeteasePlaylistTracks } from "@/lib/neteasePlaylist";
import { toMusicInfo } from "@/lib/platforms";
import { ERROR_CODE, toAppError, type AppError } from "@/lib/errors";
import { adminHeaders } from "@/lib/adminToken";
import { getSyncManager } from "@/lib/sync";
import type {
  CustomSourceScript,
  MusicInfo,
  RawPlatformTrack,
  ResolvedAudioResult,
} from "@/types/music";
import type { PlatformId, QualityKey } from "@/lib/platforms";

/* ============================ 传输层 ============================ */
const GET_CACHE = new Map<string,{expires:number,data:unknown}>();
const APP_INTERNAL = Capacitor.isNativePlatform();

async function appCatalogSearch(keyword: string, scope: "all" | PlatformId): Promise<any> {
  const targets = scope === "all" ? CATALOG_PLATFORMS : [scope];
  const settled = await Promise.allSettled(
    targets.map(async (id) => {
      const key = cacheKey(id, "search", `${keyword}|1|${LIMIT.searchPageSize}`);
      // 空结果不写缓存：上游偶发返回 0 条时不能把「空」钉住 6 小时
      const { data, cached } = await cachedCatalog(
        key,
        id,
        "search",
        () => PLATFORM_ADAPTERS[id].search(keyword, 1, LIMIT.searchPageSize),
        (tracks) => Array.isArray(tracks) && tracks.length > 0
      );
      return { id, tracks: data, cached };
    })
  );
  const data: RawPlatformTrack[] = [];
  const counts: Record<string, number> = {};
  const errors: Record<string, string> = {};
  const cachedPlatforms: string[] = [];
  settled.forEach((result, index) => {
    const id = targets[index];
    if (result.status === "fulfilled") {
      counts[id] = result.value.tracks.length;
      data.push(...result.value.tracks);
      if (result.value.cached) cachedPlatforms.push(id);
    } else {
      counts[id] = 0;
      errors[id] = String(result.reason);
    }
  });
  return { success: true, data, counts, errors, cachedPlatforms };
}

async function request<T>(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  const timeoutMs = init?.timeoutMs ?? LIMIT.resolveTimeout;
  const cacheable = !init?.method && (url.startsWith(API.search) || url.startsWith(API.charts));
  const hit = cacheable ? GET_CACHE.get(url) : undefined;
  if (hit && hit.expires > Date.now()) return hit.data as T;
  // 音源管理写接口：自动附带管理员令牌（公网 ADMIN_TOKEN 模式；本地未配置时为空头）
  const method = init?.method ?? "GET";
  const needsAuth = url.startsWith(API.sources) && method !== "GET";
  const headers = needsAuth ? { ...(init?.headers ?? {}), ...adminHeaders() } : init?.headers;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, headers, signal: controller.signal });
    const text = await res.text();
    try {
      const data = JSON.parse(text) as T;
      if (cacheable && res.ok && (data as { success?: boolean })?.success !== false) {
        GET_CACHE.set(url, { expires: Date.now() + 60_000, data });
      }
      return !res.ok && data && typeof data === "object" ? { ...data, success: false } : data;
    } catch {
      // 网关超时常返回 HTML 错误页，转换为可读错误而非 JSON 解析异常
      if (/^\s*<!doctype html|^\s*<html/i.test(text) || !res.ok) {
        throw Object.assign(
          new Error(`解析服务返回异常响应（HTTP ${res.status}），上游可能超时`),
          { code: ERROR_CODE.UPSTREAM_UNAVAILABLE }
        );
      }
      throw new Error("服务返回了无法解析的响应");
    }
  } catch (e: unknown) {
    if (e instanceof Error && e.name === "AbortError") {
      throw Object.assign(new Error(`请求超时（${Math.round(timeoutMs / 1000)}s）`), {
        code: ERROR_CODE.UPSTREAM_UNAVAILABLE,
      });
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const post = <T>(url: string, body: unknown, timeoutMs?: number) =>
  request<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    timeoutMs,
  });

/**
 * 记录播放（POST），并把响应内容交给调用方。
 * 统一走这里是为了让「播放次数合并了没有」能被上层读到：
 * 同一首歌在合并窗口内的重复播放不会再新增流水行，只累加 playCount。
 */
export const recordPlayRequest = async (
  platform: string,
  track: RawPlatformTrack
): Promise<{ merged?: boolean; playCount?: number } | null> => {
  try {
    const json = await post<{ success: boolean; merged?: boolean; data?: { playCount?: number } }>(
      API.user,
      { action: "record_play", platform, trackData: track },
      15_000
    );
    return json.success ? { merged: json.merged, playCount: json.data?.playCount } : null;
  } catch {
    // 上报失败（离线/超时）：入云同步离线队列，联网后由 SyncManager 补录，不丢播放记录
    getSyncManager().enqueuePlayRecord(platform, track, 1);
    return null;
  }
};

/* ============================ 通用响应契约 ============================ */

export interface ServiceResult<T> {
  ok: boolean;
  data: T;
  error?: AppError;
  /** 数据来自本机目录缓存（用户可感知：断网/弱网时仍有内容可看） */
  cached?: boolean;
}

/**
 * 歌词实际来源。
 *
 * 跨平台回退后，「歌词是哪来的」对用户有意义：网易云没有的曲目，
 * 歌词可能来自 QQ 或酷狗。UI 需要据此标注，避免用户误以为
 * 平台写错了。
 */
export type LyricSourceId = "own" | "qq" | "kugou" | "netease-lookup";

export const LYRIC_SOURCE_LABEL: Record<LyricSourceId, string> = {
  own: "本平台",
  qq: "QQ音乐",
  kugou: "酷狗音乐",
  "netease-lookup": "网易云匹配",
};

const ok = <T>(data: T): ServiceResult<T> => ({ ok: true, data });
const okCached = <T>(data: T): ServiceResult<T> => ({ ok: true, data, cached: true });
const fail = <T>(data: T, e: unknown, code?: AppError["code"]): ServiceResult<T> => ({
  ok: false,
  data,
  error: toAppError(e, code),
});

const localResult = <T>(fallback: T, execute: () => T): ServiceResult<T> => {
  try { return ok(execute()); } catch (error) { return fail(fallback, error); }
};

/**
 * 进行中的目录请求（按缓存键合并），实现见 inflight.ts。
 *
 * 为什么需要：搜索连点「重试」、切平台后立刻切回、发现页与搜索页
 * 同时请求同一榜单时，会出现同一上游被并发打多次 —— 既浪费配额，
 * 也更容易触发限流，反而让「取不到资料」更频繁。
 */
const withInflight = sharedInflight.run;

/**
 * App 端目录读取的统一入口：缓存优先 + 网络降级。
 *
 *  - 命中新鲜缓存：立即返回（页面秒开），同时后台静默刷新，供下次使用；
 *  - 未命中或已陈旧：走网络，成功写缓存；
 *  - 网络失败但有陈旧缓存：返回陈旧数据（cached=true），而不是空白页；
 *  - 都没有：抛出原错误，由调用方转成结构化 AppError。
 */
async function cachedCatalog<T>(
  key: string,
  platform: string,
  op: string,
  load: () => Promise<T>,
  shouldCache: (value: T) => boolean = () => true
): Promise<{ data: T; cached: boolean }> {
  const hit = readCached<T>(key);
  if (hit?.fresh && shouldCache(hit.data)) {
    // 后台刷新同样走 in-flight 合并：多个组件同时命中同一缓存时只刷新一次
    void withInflight(key, load)
      .then((fresh) => {
        if (shouldCache(fresh)) writeCached({ platform, op, key, data: fresh });
      })
      .catch(() => {
        /* 后台刷新失败不影响本次返回 */
      });
    return { data: hit.data, cached: true };
  }
  try {
    const data = await withInflight(key, load);
    if (shouldCache(data)) writeCached({ platform, op, key, data });
    return { data, cached: false };
  } catch (e) {
    if (hit && shouldCache(hit.data)) return { data: hit.data, cached: true };
    throw e;
  }
}

/* ============================ 目录服务 ============================ */

export interface ChartMeta {
  id: string;
  name: string;
  cover?: string;
  updateFrequency?: string;
}

export const localMusicService = {
  async scan(): Promise<ServiceResult<Array<{ id: string; title: string; artist: string; album: string; duration: number; uri: string; mimeType?: string }>>> {
    if (!APP_INTERNAL) return ok([]);
    try { const { registerPlugin } = await import("@capacitor/core"); const bridge = registerPlugin<any>("LocalMusic"); const permission = await bridge.requestPermission(); if (!permission?.granted) return fail([], "请允许访问设备音乐文件"); const result = await bridge.scan(); return ok(result?.tracks ?? []); } catch (e) { return fail([], e); }
  },
};

export const catalogService = {
  /** 平台官方榜单列表 */
  async charts(platform: PlatformId): Promise<ServiceResult<ChartMeta[]>> {
    try {
      if (APP_INTERNAL) {
        const adapter = PLATFORM_ADAPTERS[platform];
        if (!adapter?.catalog) return fail([], "该平台暂未接入在线目录", ERROR_CODE.CATALOG_UNAVAILABLE);
        const { data, cached } = await cachedCatalog(
          cacheKey(platform, "charts"),
          platform,
          "charts",
          () => adapter.getCharts(),
          (list) => Array.isArray(list) && list.length > 0
        );
        return cached ? okCached(data) : ok(data);
      }
      const json = await request<{ success: boolean; charts?: ChartMeta[]; error?: string }>(
        `${API.charts}?platform=${platform}&list=1`,
        { timeoutMs: 15_000 }
      );
      return json.success ? ok(json.charts ?? []) : fail([], json.error, ERROR_CODE.CATALOG_UNAVAILABLE);
    } catch (e) {
      return fail([], e, ERROR_CODE.CATALOG_UNAVAILABLE);
    }
  },

  /** 指定榜单的实时曲目 */
  async chartTracks(
    platform: PlatformId,
    chartId?: string | null
  ): Promise<ServiceResult<RawPlatformTrack[]>> {
    try {
      const qs = chartId ? `&chartId=${encodeURIComponent(chartId)}` : "";
      if (APP_INTERNAL) {
        const adapter = PLATFORM_ADAPTERS[platform];
        if (!adapter?.catalog) return fail([], "该平台暂未接入在线目录", ERROR_CODE.CATALOG_UNAVAILABLE);
        const { data, cached } = await cachedCatalog(
          cacheKey(platform, "chartTracks", chartId ?? ""),
          platform,
          "chartTracks",
          () => adapter.getTopList(chartId ?? undefined),
          (list) => Array.isArray(list) && list.length > 0
        );
        return cached ? okCached(data) : ok(data);
      }
      const json = await request<{ success: boolean; data?: RawPlatformTrack[]; error?: string }>(
        `${API.charts}?platform=${platform}${qs}`,
        { timeoutMs: 20_000 }
      );
      return json.success
        ? ok(json.data ?? [])
        : fail([], json.error, ERROR_CODE.CATALOG_UNAVAILABLE);
    } catch (e) {
      return fail([], e, ERROR_CODE.CATALOG_UNAVAILABLE);
    }
  },

  /** 跨平台聚合搜索 */
  async search(
    keyword: string,
    scope: "all" | PlatformId
  ): Promise<
    ServiceResult<{
      tracks: RawPlatformTrack[];
      counts: Record<string, number>;
      errors: Record<string, string>;
      cachedPlatforms: string[];
    }>
  > {
    const empty = { tracks: [], counts: {}, errors: {}, cachedPlatforms: [] as string[] };
    try {
      const json = APP_INTERNAL
        ? await appCatalogSearch(keyword, scope)
        : await request<{
            success: boolean;
            data?: RawPlatformTrack[];
            counts?: Record<string, number>;
            errors?: Record<string, string>;
            error?: string;
          }>(
            `${API.search}?keyword=${encodeURIComponent(keyword)}&platform=${scope}&pageSize=${LIMIT.searchPageSize}`,
            { timeoutMs: 25_000 }
          );
      return json.success
        ? ok({
            tracks: json.data ?? [],
            counts: json.counts ?? {},
            errors: json.errors ?? {},
            cachedPlatforms: (json as { cachedPlatforms?: string[] }).cachedPlatforms ?? [],
          })
        : fail(empty, json);
    } catch (e) {
      return fail(empty, e);
    }
  },

  /** 歌手主页 */
  async artist(name: string): Promise<ServiceResult<unknown | null>> {
    try {
      if (APP_INTERNAL) {
        /**
         * 歌手资料回退链：网易云 → 酷狗。
         *
         * 网易云没有的艺人（网络歌手、翻唱达人）此前点开就是空页。
         * 酷狗覆盖更广，且提供简介、歌曲数、热门歌曲，足以撑起歌手页。
         */
        const clean = name.trim();
        if (!clean) return ok(null);

        /**
         * 网易云优先；不足时用酷狗补齐。
         *
         * 实测（2026-12-05）网易云几乎覆盖所有歌手（热门歌曲普遍 50 首），
         * 但 **briefDesc 大多为空** —— 李荣浩、周杰伦都是「简介 无」。
         * 所以回退的真实价值不是「找不到歌手」，而是「歌手页缺简介」。
         *
         * 策略：
         *   1. 网易云返回了热门歌曲/简介 → 用它（数据最全）；
         *   2. 网易云有歌手但缺简介 → 调酷狗补简介，其余字段仍用网易云；
         *   3. 网易云完全拿不到 → 整页用酷狗。
         */
        let ne: Awaited<ReturnType<NonNullable<typeof PLATFORM_ADAPTERS.netease.getArtist>>> | null = null;
        try {
          ne = (await PLATFORM_ADAPTERS.netease.getArtist?.(clean)) ?? null;
        } catch {
          ne = null;
        }

        const neHasData = !!ne && ((ne.hotSongs?.length ?? 0) > 0 || Boolean(String(ne.briefDesc || "").trim()));
        const neNeedsBrief = !!ne && !String(ne.briefDesc || "").trim();

        if (neHasData && !neNeedsBrief) return ok(ne);

        // 简介缺失或网易云无数据：取酷狗资料用于补齐
        try {
          const kg = await fetchKugouArtist(clean);
          if (kg) {
            if (ne && neHasData) {
              // 只补简介，保留网易云的热门歌曲与专辑（数据更贴合产品既有交互）
              return ok({ ...ne, briefDesc: kg.briefDesc || ne.briefDesc, briefSource: "kugou" });
            }
            return ok({
              id: kg.id,
              name: kg.name,
              avatar: kg.avatar,
              briefDesc: kg.briefDesc,
              musicSize: kg.musicSize,
              albumSize: kg.albumSize,
              hotSongs: kg.hotSongs.map((song) => ({
                id: song.hash,
                platformId: "kugou",
                name: song.name,
                artists: [{ name: kg.name }],
                album: { id: song.albumId, name: "" },
                duration: song.duration,
                nativeParams: { hash: song.hash, songmid: song.hash, albumId: song.albumId },
              })),
              // 酷狗专辑列表：此前酷狗回退的歌手页没有「专辑」页签内容
              albums: kg.albums.map((album) => ({
                id: album.id,
                name: album.name,
                cover: album.cover,
                size: album.size,
                publishTime: album.publishTime,
              })),
              source: "kugou",
            });
          }
        } catch {
          /* 酷狗也失败：返回 null，UI 显示未找到 */
        }
        return ok(null);
      }
      const json = await request<{ success: boolean; data?: unknown; error?: string }>(
        `${API.artist}?name=${encodeURIComponent(name)}`,
        { timeoutMs: 20_000 }
      );
      return json.success ? ok(json.data ?? null) : fail(null, json.error);
    } catch (e) {
      return fail(null, e);
    }
  },

  /**
   * 歌单广场分页列表。
   *
   * App 端（静态导出）没有 /api 路由，旧实现直接 fetch('/api/music/playlists')
   * 会拿到 404 页面 → JSON 解析失败 → 歌单广场/风格大厅空白。
   * 这里统一走服务层：原生走上游直连，Web 走 API 路由。
   */
  async playlistSquare(
    cat: string,
    page = 1,
    limit = 24
  ): Promise<ServiceResult<{ total: number; playlists: SquarePlaylist[] }>> {
    const empty = { total: 0, playlists: [] as SquarePlaylist[] };
    try {
      if (APP_INTERNAL) {
        const key = cacheKey("netease", "playlistSquare", `${cat}|${page}|${limit}`);
        const { data, cached } = await cachedCatalog(
          key,
          "netease",
          "playlistSquare",
          async () => PLATFORM_ADAPTERS.netease.getPlaylistSquare?.(cat, page, limit),
          (value) => !!value && Array.isArray(value.playlists)
        );
        if (!data) return fail(empty, "当前平台未接入歌单广场");
        return cached ? okCached(data) : ok(data);
      }
      const json = await request<{
        success: boolean;
        data?: SquarePlaylist[];
        total?: number;
        error?: string;
      }>(
        `/api/music/playlists?cat=${encodeURIComponent(cat)}&page=${page}&limit=${limit}`,
        { timeoutMs: 20_000 }
      );
      return json.success
        ? ok({ total: json.total ?? (json.data?.length ?? 0), playlists: json.data ?? [] })
        : fail(empty, json.error, ERROR_CODE.CATALOG_UNAVAILABLE);
    } catch (e) {
      return fail(empty, e, ERROR_CODE.CATALOG_UNAVAILABLE);
    }
  },

  /** 歌手专区分页列表（App 端直连上游，Web 走 API 路由） */
  async artistSquare(
    category: string,
    page = 1,
    limit = 24
  ): Promise<ServiceResult<{ total: number; hasMore: boolean; artists: SquareArtist[] }>> {
    const empty = { total: 0, hasMore: false, artists: [] as SquareArtist[] };
    try {
      if (APP_INTERNAL) {
        const key = cacheKey("netease", "artistSquare", `${category}|${page}|${limit}`);
        const { data, cached } = await cachedCatalog(
          key,
          "netease",
          "artistSquare",
          async () => PLATFORM_ADAPTERS.netease.getArtistSquare?.(category, page, limit),
          (value) => !!value && Array.isArray(value.artists)
        );
        if (!data) return fail(empty, "当前平台未接入歌手专区");
        return cached ? okCached(data) : ok(data);
      }
      const json = await request<{
        success: boolean;
        data?: SquareArtist[];
        total?: number;
        hasMore?: boolean;
        error?: string;
      }>(
        `/api/music/artists?category=${encodeURIComponent(category)}&page=${page}&limit=${limit}`,
        { timeoutMs: 20_000 }
      );
      return json.success
        ? ok({
            total: json.total ?? (json.data?.length ?? 0),
            hasMore: json.hasMore ?? false,
            artists: json.data ?? [],
          })
        : fail(empty, json.error, ERROR_CODE.CATALOG_UNAVAILABLE);
    } catch (e) {
      return fail(empty, e, ERROR_CODE.CATALOG_UNAVAILABLE);
    }
  },

  /** 专辑曲目（歌手页「专辑」页签用，真实数据） */
  async playlistDetail(playlistId: string): Promise<ServiceResult<any | null>> {
    if (APP_INTERNAL) {
      try {
        const adapter = PLATFORM_ADAPTERS.netease;
        const tracks = await adapter.getTopList(playlistId);
        return ok({ id: playlistId, name: "网易云歌单", description: "在线歌单", cover: tracks[0]?.picUrl || "", playCount: 0, trackCount: tracks.length, tags: [], tracks });
      } catch (e) { return fail(null, e); }
    }
    try { const json = await request<{ success: boolean; data?: any; error?: string }>(`/api/music/playlists?id=${encodeURIComponent(playlistId)}`, { timeoutMs: 20_000 }); return json.success ? ok(json.data ?? null) : fail(null, json.error); } catch (e) { return fail(null, e); }
  },

  async albumTracks(albumId: string): Promise<ServiceResult<RawPlatformTrack[]>> {
    const empty: RawPlatformTrack[] = [];
    try {
      if (APP_INTERNAL) {
        /**
         * 专辑曲目双来源：网易云 → 酷狗。
         *
         * 歌手页回退到酷狗时，专辑 id 也是酷狗的；若只查网易云，
         * 点开专辑必然为空。这里按「先网易云、无结果再酷狗」的顺序，
         * 两个来源的 id 不会冲突（数字 id vs 数字 id，但请求的是不同上游）。
         */
        const { data, cached } = await cachedCatalog(
          cacheKey("netease", "albumTracks", albumId),
          "netease",
          "albumTracks",
          async () => {
            const ne = (await PLATFORM_ADAPTERS.netease.getAlbumTracks?.(albumId)) ?? [];
            if (ne.length) return ne;
            const kg = await fetchKugouAlbumTracks(albumId);
            return kg.map((song) => ({
              id: song.id,
              platformId: "kugou" as const,
              name: song.name,
              artists: song.singer ? [{ name: song.singer }] : [],
              album: { id: song.albumId, name: "" },
              duration: song.duration,
              nativeParams: { hash: song.id, songmid: song.id, albumId: song.albumId },
            }));
          },
          (list) => Array.isArray(list) && list.length > 0
        );
        return cached ? okCached(data) : ok(data);
      }
      const json = await request<{ success: boolean; data?: RawPlatformTrack[]; error?: string }>(
        `${API.album}?id=${encodeURIComponent(albumId)}`,
        { timeoutMs: 20_000 }
      );
      return json.success ? ok(json.data ?? empty) : fail(empty, json);
    } catch (e) {
      return fail(empty, e);
    }
  },

  /** 评论（Android 直接走平台适配器） */
  async comments(musicInfo: MusicInfo, limit = 20): Promise<ServiceResult<{ total: number; hot: unknown[]; latest: unknown[] }>> {
    try {
      const adapter = PLATFORM_ADAPTERS[musicInfo.platform];
      if (APP_INTERNAL) return ok((await adapter?.getComments?.(musicInfo.id, limit)) ?? { total: 0, hot: [], latest: [] });
      const json = await post<{ success: boolean; total?: number; hot?: unknown[]; latest?: unknown[]; error?: string }>(API.comments, { musicInfo, limit }, 15_000);
      return json.success ? ok({ total: json.total ?? 0, hot: json.hot ?? [], latest: json.latest ?? [] }) : fail({ total: 0, hot: [], latest: [] }, json.error);
    } catch (e) { return fail({ total: 0, hot: [], latest: [] }, e); }
  },

  /** 歌词（含跨平台回退；yrc 为逐字歌词，可能为空） */
  async lyric(
    musicInfo: MusicInfo,
    sourceId?: number | null
  ): Promise<ServiceResult<{ lyric: string; tlyric: string; yrc: string; source?: LyricSourceId }>> {
    const empty = { lyric: "", tlyric: "", yrc: "", source: undefined as LyricSourceId | undefined };
    try {
      if (APP_INTERNAL) {
        /**
         * 跨平台歌词回退链。
         *
         * 1. 先走曲目自身平台（QQ → QQ，酷狗 → 酷狗），命中率最高；
         * 2. 没拿到时按「QQ → 酷狗 → 网易云」尝试其他来源；
         * 3. 全部失败才返回空歌词 —— 歌词是增强项，不能阻断播放。
         *
         * 这一步解决的是「能播但没歌词」：用户在 QQ/酷狗 搜到的歌，
         * 此前只能回网易云取词，网易云没有该条目时就彻底没有歌词。
         */
        const nativeId =
          musicInfo.platform === "kugou"
            ? String(musicInfo.nativeParams?.hash ?? musicInfo.id)
            : String(musicInfo.nativeParams?.songmid ?? musicInfo.id);

        /**
         * 歌词来源记入诊断账本。
         * 「这首歌为什么没歌词」是高频用户提问，必须能从导出记录里看出
         * 走了哪几个来源、哪个成功 —— 只记来源名，不记歌词正文。
         */
        const lyricStart = Date.now();
        const noteLyric = (provider: string, okFlag: boolean, chars = 0) =>
          recordDiagnostic({
            scope: "resolve",
            op: `lyric:${musicInfo.platform}:${provider}`,
            ok: okFlag,
            ms: Date.now() - lyricStart,
            error: okFlag ? undefined : `${chars} chars`,
          });

        const ownAdapter = PLATFORM_ADAPTERS[musicInfo.platform];
        if (ownAdapter?.getLyric && nativeId) {
          try {
            const own = await ownAdapter.getLyric(nativeId);
            if (own?.lyric) {
              noteLyric("own", true, own.lyric.length);
              return ok({ lyric: own.lyric, tlyric: own.tlyric ?? "", yrc: own.yrc ?? "", source: "own" as LyricSourceId });
            }
            noteLyric("own", false, 0);
          } catch {
            noteLyric("own", false, 0);
          }
        }

        const fallbacks: Array<{ provider: "qq" | "kugou"; id: string }> = [];
        /**
         * 只有 ID 确实属于该平台时才用它。
         *
         * 坑：各平台都把主 ID 写进 nativeParams.songmid（酷我的 rid、咪咕的
         * copyrightId 也会落到这里），直接拿去问 QQ 只会得到 code 24001 空歌词。
         * 因此按 platform 精确取字段，不做跨平台的「songmid 猜测」。
         */
        if (musicInfo.platform === "qq") {
          const mid = musicInfo.nativeParams?.songmid;
          if (mid) fallbacks.push({ provider: "qq", id: String(mid) });
        } else if (musicInfo.platform === "kugou") {
          const h = musicInfo.nativeParams?.hash;
          if (h) fallbacks.push({ provider: "kugou", id: String(h) });
        }
        // 网易云作为最后的跨平台回退：按歌名+歌手搜到同一首再取词
        for (const item of fallbacks) {
          try {
            const got = await fetchLyricFromProvider(item.provider, item.id);
            if (got?.lyric) {
              noteLyric(item.provider, true, got.lyric.length);
              return ok({ lyric: got.lyric, tlyric: got.tlyric ?? "", yrc: got.yrc ?? "", source: item.provider as LyricSourceId });
            }
            noteLyric(item.provider, false, 0);
          } catch {
            noteLyric(item.provider, false, 0);
          }
        }

        // 兜底：用歌名在网易云搜索并取词（跨平台曲目没有网易云 ID 时）
        try {
          const search = await PLATFORM_ADAPTERS.netease.search(
            `${musicInfo.name} ${musicInfo.artist}`.trim(),
            1,
            3
          );
          const hit = search.find(
            (t) => normalizeTitle(t.name) === normalizeTitle(musicInfo.name)
          );
          if (hit) {
            const ne = await PLATFORM_ADAPTERS.netease.getLyric?.(hit.id);
            if (ne?.lyric) {
              noteLyric("netease-lookup", true, ne.lyric.length);
              return ok({ lyric: ne.lyric, tlyric: ne.tlyric ?? "", yrc: ne.yrc ?? "", source: "netease-lookup" as LyricSourceId });
            }
          }
          noteLyric("netease-lookup", false, 0);
        } catch {
          noteLyric("netease-lookup", false, 0);
        }

        return ok(empty);
      }
      const json = await post<{
        success: boolean;
        lyric?: string;
        tlyric?: string;
        yrc?: string;
        source?: string;
        error?: string;
      }>(API.lyric, { musicInfo, sourceId: sourceId ?? null }, 15_000);
      const webSource = (json as { source?: string }).source;
      return json.success
        ? ok({
            lyric: json.lyric ?? "",
            tlyric: json.tlyric ?? "",
            yrc: json.yrc ?? "",
            source: (webSource && webSource in LYRIC_SOURCE_LABEL ? webSource : undefined) as
              | LyricSourceId
              | undefined,
          })
        : fail(empty, json);
    } catch (e) {
      return fail(empty, e);
    }
  },

  /**
   * 清空本机目录缓存（设置页「清除缓存」用）。
   * 返回是否执行成功；Web 端没有本机目录缓存，直接返回 true。
   */
  async clearCache(): Promise<boolean> {
    if (!APP_INTERNAL) return true;
    try {
      clearCatalogCache();
      return true;
    } catch {
      return false;
    }
  },
};

/* ============================ 解析服务 ============================ */

export interface ResolvePayload {
  musicInfo: MusicInfo;
  sourceId: number | null;
  sourceMode: "single" | "auto";
  quality: QualityKey;
  publicFallback: boolean;
}

/**
 * App 端选出用于端侧解析的音源脚本。
 *
 * 规则（与 Web 服务端的候选链语义保持一致）：
 *  - 优先取**当前已启用**且支持该平台的音源；
 *  - 用户明确指定 sourceId 时只取那一个；
 *  - 找不到已启用的，就取第一个声明支持该平台的用户音源（用户导入了就是想用）；
 *  - 内置源（id=0）自 3.0.0 起携带真实多通道脚本并默认启用，
 *    与用户导入的音源一样走端侧 LX 运行时。
 *
 * 返回空字符串表示「App 内无可用端侧音源脚本」，调用方应直接走公开直链通道。
 */
function pickAppActiveSourceCode(platform: string): string {
  try {
    return pickActiveSourceCode(localSources(), platform);
  } catch {
    return "";
  }
}

export const resolveService = {
  /** 解析可播放直链 */
  async resolve(payload: ResolvePayload): Promise<ServiceResult<ResolvedAudioResult | null>> {
    if (APP_INTERNAL) {
      /**
       * 端侧解析缓存（8 分钟）：单曲循环 / 切回上一首 / 失败重试
       * 都会在几分钟内重复解析同一首歌，白白撞上游限流。
       * 键里带音源选择，用户换源后不会命中旧结果。
       */
      const persistentKey = resolveCacheKey(
        payload.musicInfo.platform,
        payload.musicInfo.id,
        payload.quality,
        payload.sourceId,
        payload.sourceMode
      );
      const cachedResult = loadResolveCached(persistentKey);
      if (cachedResult) return ok(cachedResult);

      // App 内独立运行：优先走用户授权的端侧 LX 音源脚本，
      // 失败再退回宿主内置的公开直链通道（星海 / GD / 网易官方）。
      const traces: string[] = [];
      /**
       * 结构化尝试记录（供「一键诊断」直接展示）。
       * traces 是给人读的一句话摘要，attempts 是给 UI 逐条渲染的表格。
       */
      const tried: NonNullable<AppError["attempts"]> = [];
      let matchNote: string | undefined;
      const noteTried = (sourceName: string, okFlag: boolean, quality: string | null, error?: string, ms?: number) =>
        tried.push({ sourceName, quality, success: okFlag, error, ms });
      const lxCode = pickAppActiveSourceCode(payload.musicInfo.platform);
      if (lxCode) {
        try {
          const { result, attempts } = await resolveWithClientLx(lxCode, payload.musicInfo, payload.quality);
          /**
           * 端侧 LX 结果交付前探针校验。
           *
           * 与 Web 服务端同一原则：LX 脚本可能返回了另一首歌、或一个 302→404
           * 的错误页。没有探针的话，用户会听到「放不出来」而不是换源成功。
           */
          const check = await probeAudioUrl(result.url);
          const sizeCheck = check.ok
            ? sizeMatchesDuration(check.contentLength, result.url, payload.musicInfo.duration, check.contentType)
            : { ok: false, reason: check.reason ?? "探针未通过" };
          if (!check.ok || !sizeCheck.ok) {
            throw new Error(`端侧音源直链校验未通过：${sizeCheck.reason ?? "非音频响应"}`);
          }
          traces.push(`端侧音源「${result.sourceName}」解析成功（${attempts.map((a) => a.quality).join("→")}）`);
          const resolved = { ...result, engine: "lx" as const, attempts: attempts.map((a) => ({
            sourceId: null,
            sourceName: result.sourceName ?? "端侧音源",
            quality: a.quality as QualityKey,
            success: !a.error,
            error: a.error,
          })) };
          saveResolveCached(persistentKey, resolved);
          return ok(resolved);
        } catch (e: any) {
          traces.push(`端侧音源失败：${e?.message || String(e)}`);
          noteTried("端侧 LX 音源", false, payload.quality, e?.message || String(e));
        }
      } else {
        traces.push("App 内无已授权的端侧音源脚本");
        noteTried("端侧 LX 音源", false, payload.quality, "无已启用的端侧音源脚本");
      }

      try {
        const direct = await resolvePublicDirectLink(payload.musicInfo, payload.quality, { expectedDuration: payload.musicInfo.duration });
        const detail = direct.trace.map((item) => `${item.channel}: ${item.detail || "失败"}`).join("；");
        if (direct.result) {
          const directResolved = { url: direct.result.url, quality: direct.result.quality, requestedQuality: payload.quality, sourceName: direct.result.channel, engine: "public-direct" as const, probed: direct.result.probed, candidates: direct.candidates.map((item) => ({ url: item.url, channel: item.channel, quality: item.quality })) };
          saveResolveCached(persistentKey, directResolved);
          return ok(directResolved);
        }
        traces.push(detail);
        // 逐通道记录：用户能看到「星海超时 / GD 无直链」这类具体原因
        for (const item of direct.trace) {
          noteTried(`公开直链 · ${item.channel}`, item.ok, payload.quality, item.detail);
        }
      } catch (e) {
        traces.push(e instanceof Error ? e.message : String(e));
        noteTried("公开直链通道", false, payload.quality, e instanceof Error ? e.message : String(e));
      }

      /**
       * 跨平台同曲换源（与 Web 服务端语义一致）。
       *
       * 为什么 App 端必须有这一步：公开直链通道只覆盖网易云；
       * QQ / 酷狗 / 酷我 的曲目在用户没有导入 LX 音源时，原本没有任何播放通路，
       * 用户看到的是「能搜到、点不动」。这里按歌名 + 歌手 + 时长在网易云
       * 匹配同一首歌（阈值 60 分、歌手一票否决），再走网易云通道解析。
       */
      if (payload.musicInfo.platform !== "netease") {
        try {
          const { findNeteaseEquivalentDetailed } = await import("@/lib/crossPlatform");
          const outcome = await findNeteaseEquivalentDetailed(payload.musicInfo, 6000);
          if (outcome.match) {
            const via = await resolvePublicDirectLink(outcome.match.musicInfo, payload.quality, {
              expectedDuration: outcome.match.musicInfo.duration,
            });
            if (via.result) {
              const crossResolved = {
                url: via.result.url,
                quality: via.result.quality,
                requestedQuality: payload.quality,
                sourceName: `跨平台换源 → 网易云 · ${via.result.channel}`,
                engine: "cross-platform" as const,
                probed: via.result.probed,
                candidates: via.candidates.map((item) => ({ url: item.url, channel: item.channel, quality: item.quality })),
                substitute: {
                  platform: "netease",
                  id: outcome.match.musicInfo.id,
                  name: outcome.match.musicInfo.name,
                  artist: outcome.match.musicInfo.artist,
                  score: outcome.match.score,
                  reason: outcome.match.reason,
                },
              };
              saveResolveCached(persistentKey, crossResolved);
              return ok(crossResolved);
            }
            traces.push(`跨平台换源：匹配到网易云「${outcome.match.musicInfo.name}」，但网易云通道解析失败`);
            matchNote = `匹配到「${outcome.match.musicInfo.name} - ${outcome.match.musicInfo.artist}」（得分 ${outcome.match.score}），但网易云通道也未取到直链`;
          } else if (outcome.nearest) {
            const note = `网易云最接近「${outcome.nearest.name} - ${outcome.nearest.artist}」（得分 ${outcome.nearest.score} < 60），不用翻唱冒充原唱`;
            traces.push(`跨平台换源：${note}`);
            matchNote = note;
          } else {
            traces.push("跨平台换源：网易云目录未找到同一首歌");
            matchNote = "网易云目录未找到同一首歌";
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          traces.push(`跨平台换源失败：${msg}`);
          matchNote = `跨平台匹配出错：${msg}`;
        }
      } else {
        matchNote = "该曲目本身就是网易云，无需跨平台匹配";
      }

      /**
       * 解析失败写入诊断账本。
       *
       * 用户反馈「点播放没反应/放不出来」时，诊断导出里必须有这一条，
       * 才能看出是「无音源」还是「所有通道都失败」还是「匹配不到」。
       * 只记平台与失败摘要（sanitizeDiagText 会去掉 URL 查询串）。
       */
      recordDiagnostic({
        scope: "resolve",
        op: `${payload.musicInfo.platform}:${payload.quality}`,
        ok: false,
        error: traces.join(" | "),
      });
      /**
       * 失败结果携带结构化诊断信息。
       * 一键诊断面板据此逐条渲染「试过什么、各自怎么失败」，
       * 用户不必描述现象，截图即可定位。
       */
      return {
        ok: false,
        data: null,
        error: {
          ...toAppError({ error: traces.join(" | ") || "所有音源均未返回可播放直链" }),
          attempts: tried,
          matchNote,
        },
      };
    }
    try {
      const json = await post<{
        success: boolean;
        data?: ResolvedAudioResult;
        error?: string;
        code?: string;
        attempts?: unknown[];
        suggestions?: string[];
        lxMusicInfo?: unknown;
        realTrack?: unknown;
      }>(API.resolve, payload, LIMIT.resolveTimeout);

      if (json.success && json.data?.url) return ok(json.data);
      /**
       * 保留服务端的完整诊断信息。
       *
       * 此前这里只做了 toAppError(json)，把服务端返回的 attempts 丢掉了 ——
       * Web 端因此永远看不到「试过哪些音源、各自怎么失败」。
       * 现在把 attempts 与建议一起透传到结构化错误里。
       */
      const appErr = toAppError(json);
      const serverAttempts = Array.isArray(json.attempts)
        ? (json.attempts as Array<Record<string, unknown>>)
            .filter((item) => item && typeof item === "object")
            .map((item) => ({
              sourceName: String(item.sourceName ?? "未知来源"),
              quality: item.quality == null ? null : String(item.quality),
              success: item.success === true,
              error: item.error == null ? undefined : String(item.error),
              ms: Number.isFinite(Number(item.ms)) ? Number(item.ms) : undefined,
            }))
        : [];
      return {
        ok: false,
        data: null,
        error: {
          ...appErr,
          detail: json.error ?? appErr.detail,
          attempts: serverAttempts.length ? serverAttempts : undefined,
          suggestions: json.suggestions?.length ? json.suggestions.map(String) : appErr.suggestions,
        },
      };
    } catch (e) {
      return fail(null, e);
    }
  },

  /** 媒体错误容灾：获取其他通道的备选直链 */
  async alternates(
    musicInfo: MusicInfo,
    quality: QualityKey,
    exclude: string[]
  ): Promise<ServiceResult<Array<{ url: string; channel: string }>>> {
    try {
      if (APP_INTERNAL) {
        const direct = await resolvePublicDirectLink(musicInfo, quality, { expectedDuration: musicInfo.duration, maxCandidates: 5 });
        return ok(direct.candidates.filter((item) => !exclude.includes(item.url)).map((item) => ({ url: item.url, channel: item.channel })));
      }
      const json = await post<{
        success: boolean;
        candidates?: Array<{ url: string; channel: string }>;
      }>(API.alternates, { musicInfo, quality, exclude }, 16_000);
      return ok(json.candidates ?? []);
    } catch (e) {
      return fail([], e);
    }
  },
};

/* ============================ 音源服务 ============================ */

const LOCAL_SOURCES_KEY = "music-holo-app-sources";

/**
 * App 端音源清单（存 localStorage）。
 *
 * 内置源（id=0）携带真实 LX 脚本并默认启用：网易云解析优先走
 * 端侧 LX 运行时，失败后再退回宿主的公开直链通道。
 * 规范化逻辑见 appSources.ts（纯函数，便于测试）。
 */
function localSources(): CustomSourceScript[] {
  try {
    return normalizeAppSources(JSON.parse(localStorage.getItem(LOCAL_SOURCES_KEY) || "null"));
  } catch {
    return [builtinAppSource()];
  }
}
export const sourceService = {
  async list(): Promise<ServiceResult<CustomSourceScript[]>> {
    if (APP_INTERNAL) return ok(localSources());
    try {
      const json = await request<{ success: boolean; data?: CustomSourceScript[]; error?: string }>(
        API.sources,
        { timeoutMs: 20_000 }
      );
      return json.success ? ok(json.data ?? []) : fail([], json.error);
    } catch (e) {
      return fail([], e);
    }
  },

  async importScript(code: string, name: string, description = ""): Promise<ServiceResult<CustomSourceScript | null>> {
    if (APP_INTERNAL) {
      // 优先用脚本头部的 @name / @version / @author 注释，缺失时回退到调用方传入的名字
      const meta = parseScriptMeta(code);
      const item: CustomSourceScript = {
        id: Date.now(),
        name: meta.name || name || "未命名音源",
        code,
        description: description || meta.description,
        enabled: true,
        supportedPlatforms: ["netease"],
        version: meta.version || "1.0.0",
        author: meta.author || "本机用户",
        isBuiltin: false,
      };
      const list = localSources().filter((source) => source.id !== 0);
      localStorage.setItem(LOCAL_SOURCES_KEY, JSON.stringify([item, ...list]));
      return ok(item);
    }
    try { const json = await request<{ success: boolean; data?: CustomSourceScript; error?: string }>(API.sources, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, name, description }), timeoutMs: 20_000 }); return json.success ? ok(json.data ?? null) : fail(null, json.error); } catch (e) { return fail(null, e); }
  },
  async update(id: number, code: string, name: string, description: string): Promise<ServiceResult<CustomSourceScript | null>> {
    if (APP_INTERNAL) {
      const list = localSources();
      const item = list.find((source) => source.id === id);
      if (!item) return fail(null, "音源不存在");
      // 脚本内容变了，旧的端侧 Worker 会话必须作废，否则仍在跑上一版代码
      disposeAllClientLxScripts();
      Object.assign(item, { code, name, description });
      localStorage.setItem(LOCAL_SOURCES_KEY, JSON.stringify(list));
      return ok(item);
    }
    try { const json = await request<{ success: boolean; data?: CustomSourceScript; error?: string }>(API.sources, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, code, name, description }), timeoutMs: 20_000 }); return json.success ? ok(json.data ?? null) : fail(null, json.error); } catch (e) { return fail(null, e); }
  },
  async remove(id: number): Promise<ServiceResult<null>> {
    if (APP_INTERNAL) { disposeAllClientLxScripts(); localStorage.setItem(LOCAL_SOURCES_KEY, JSON.stringify(localSources().filter((source) => source.id !== id))); return ok(null); }
    try { const json = await request<{ success: boolean; error?: string }>(`${API.sources}?id=${id}`, { method: "DELETE", timeoutMs: 20_000 }); return json.success ? ok(null) : fail(null, json.error); } catch (e) { return fail(null, e); }
  },
  async enable(id: number): Promise<ServiceResult<CustomSourceScript | null>> {
    if (APP_INTERNAL) { const list = localSources(); const item = list.find((source) => source.id === id) || null; if (!item) return fail(null, "音源不存在"); list.forEach((source) => { source.enabled = source.id === id; }); localStorage.setItem(LOCAL_SOURCES_KEY, JSON.stringify(list)); return ok(item); }
    try {
      const json = await request<{ success: boolean; data?: CustomSourceScript; error?: string }>(
        API.sources,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, enabled: true }),
          timeoutMs: 20_000,
        }
      );
      return json.success ? ok(json.data ?? null) : fail(null, json.error);
    } catch (e) {
      return fail(null, e);
    }
  },
};

/* ============================ 曲库服务 ============================ */

export const playlistImportService = {
  async import(raw: string): Promise<ServiceResult<any | null>> {
    try {
      if (!APP_INTERNAL) {
        const json = await post<{ success: boolean; data?: unknown; error?: string; code?: string }>(
          API.playlistImport, { playlistId: raw }, 90_000,
        );
        return json.success ? ok(json.data ?? null) : fail(null, json);
      }
      const idValue = await resolveNeteasePlaylistId(raw);
      if (!idValue) return fail(null, "无法识别歌单：请粘贴歌单 ID 或分享链接");
      const meta = await fetchNeteasePlaylistMeta(idValue);
      if (!meta) return fail(null, "歌单不存在、已删除或已设为隐私");
      const tracks = await fetchNeteasePlaylistTracks(meta, 500);
      if (!tracks.length) return fail(null, "歌单内没有可导入的曲目");
      const playlist = appLocalStore.createPlaylist(meta.name, `导入自网易云歌单（ID ${idValue}）`, tracks);
      return ok({ playlistId: playlist.id, name: playlist.name, imported: tracks.length, total: meta.trackCount, truncated: meta.trackCount > tracks.length });
    } catch (error) { return fail(null, error); }
  },
};

export const libraryService = {
  async favorites(): Promise<ServiceResult<unknown[]>> {
    if (APP_INTERNAL) return ok(appLocalStore.favorites());
    try {
      const json = await request<{ success: boolean; data?: unknown[]; error?: string; code?: string }>(
        `${API.user}?type=favorites`,
        { timeoutMs: 15_000 }
      );
      return json.success ? ok(json.data ?? []) : fail([], json);
    } catch (e) {
      return fail([], e);
    }
  },

  /** 歌单数量（侧栏计数） */
  async playlistCount(): Promise<number> {
    if (APP_INTERNAL) return appLocalStore.playlists().length;
    try {
      const json = await request<{ success: boolean; data?: unknown[] }>(
        `${API.user}?type=playlists`,
        { timeoutMs: 10_000 }
      );
      return json.success ? (json.data ?? []).length : 0;
    } catch {
      return 0;
    }
  },

  /** 最近播放（分页）；同一首歌跨音源只占一条，窗口 = 最近一周 / 最近一月 */
  async history(
    page = 1,
    pageSize = LIMIT.mePageSize,
    window: HistoryWindow = HISTORY_WINDOW.week
  ): Promise<ServiceResult<HistoryPage>> {
    const empty: HistoryPage = { rows: [], page: 1, pageSize, total: 0, totalPages: 1, totalPlays: 0 };
    if (APP_INTERNAL) return ok(localHistoryPage(appLocalStore.history(), { page, pageSize, window }));
    try {
      const json = await request<{
        success: boolean;
        data?: unknown[];
        page?: number;
        pageSize?: number;
        total?: number;
        totalPages?: number;
        totalPlays?: number;
        error?: string;
      }>(`${API.user}?type=history&mode=recent&window=${window}&page=${page}&pageSize=${pageSize}`, {
        timeoutMs: 15_000,
      });
      if (!json.success) return fail(empty, json);
      return ok({
        rows: json.data ?? [],
        page: json.page ?? page,
        pageSize: json.pageSize ?? pageSize,
        total: json.total ?? 0,
        totalPages: json.totalPages ?? 1,
        totalPlays: json.totalPlays ?? 0,
      });
    } catch (e) {
      return fail(empty, e);
    }
  },

  /** 听歌排行：按窗口内播放次数倒序（同一首歌跨音源合并为一条） */
  async historyTop(
    limit = LIMIT.topTracksLimit,
    window: HistoryWindow = HISTORY_WINDOW.week
  ): Promise<ServiceResult<HistoryPage>> {
    const empty: HistoryPage = { rows: [], page: 1, pageSize: limit, total: 0, totalPages: 1, totalPlays: 0 };
    if (APP_INTERNAL) return ok(localHistoryPage(appLocalStore.history(), { pageSize: limit, window, top: true }));
    try {
      const json = await request<{
        success: boolean;
        data?: unknown[];
        total?: number;
        totalPlays?: number;
        error?: string;
      }>(`${API.user}?type=historyStats&mode=top&window=${window}&limit=${limit}`, { timeoutMs: 15_000 });
      if (!json.success) return fail(empty, json);
      return ok({
        rows: json.data ?? [],
        page: 1,
        pageSize: limit,
        total: json.total ?? 0,
        totalPages: 1,
        totalPlays: json.totalPlays ?? 0,
      });
    } catch (e) {
      return fail(empty, e);
    }
  },

  async toggleFavorite(
    track: RawPlatformTrack
  ): Promise<ServiceResult<{ favorited: boolean } | null>> {
    if (APP_INTERNAL) return localResult<{ favorited: boolean } | null>(null, () => ({ favorited: appLocalStore.toggleFavorite(track) }));
    try {
      const json = await post<{ success: boolean; favorited?: boolean; error?: string; code?: string }>(
        API.user,
        {
          action: "toggle_favorite",
          platform: track.platformId,
          trackId: track.id,
          trackData: track,
        },
        15_000
      );
      // 失败时把整个响应交给 toAppError：后端 401 的结构化 code=AUTH_REQUIRED 得以保留，
      // 只传 json.error 字符串会把它退化成 UNKNOWN（toast 弹「未知错误」，真机 UI 矩阵实测复现）
      return json.success ? ok({ favorited: !!json.favorited }) : fail(null, json);
    } catch (e) {
      return fail(null, e);
    }
  },

  async clearHistory(): Promise<ServiceResult<null>> {
    try {
      if (APP_INTERNAL) { appLocalStore.clearHistory(); return ok(null); }
      const json = await post<{ success: boolean; error?: string; code?: string }>(API.user, { action: "clear_history" }, 15_000);
      return json.success ? ok(null) : fail(null, json);
    } catch (e) {
      return fail(null, e);
    }
  },

  /** 批量删除历史记录（多选删除）：本地模式返回删除条数；服务端模式调用 remove_history 端点 */
  async removeHistory(items: Array<{ platformId: string; id: string }>): Promise<ServiceResult<{ removed: number } | null>> {
    try {
      if (APP_INTERNAL) { return ok({ removed: appLocalStore.removeHistory(items) }); }
      const json = await post<{ success: boolean; removed?: number; error?: string; code?: string }>(API.user, { action: "remove_history", items }, 15_000);
      return json.success ? ok({ removed: json.removed ?? 0 }) : fail(null, json);
    } catch (e) {
      return fail(null, e);
    }
  },

  /** 记录播放（静默失败，不打断播放流程）；
   *  同一首歌在合并窗口内重复播放只会累加计数，故把响应交回调用方，用于同步列表里的次数 */
  async recordPlay(track: RawPlatformTrack) {
    try { return APP_INTERNAL ? appLocalStore.recordPlay(track) : await recordPlayRequest(track.platformId, track); }
    catch { return null; }
  },

  /** 个人歌单：Web 走用户 API，App 走本机存储，失败统一返回结构化错误。 */
  async playlists(): Promise<ServiceResult<any[]>> {
    try {
      if (APP_INTERNAL) return ok(appLocalStore.playlists().map(item => ({ id: item.id, name: item.name, description: item.description, trackCount: item.tracks.length, cover: item.tracks[0]?.picUrl || null })));
      const json = await request<{ success: boolean; data?: any[]; error?: string; code?: string }>(`${API.user}?type=playlists`, { timeoutMs: 15_000 });
      return json.success ? ok(json.data ?? []) : fail([], json);
    } catch (e) { return fail([], e); }
  },
  async createPlaylist(name: string, description?: string): Promise<ServiceResult<any>> {
    try {
      if (!name.trim()) return fail(null, "请填写歌单名称");
      if (APP_INTERNAL) return ok(appLocalStore.createPlaylist(name.trim(), description));
      const json = await post<{ success: boolean; data?: unknown; error?: string; code?: string }>(API.user, { action: "create_playlist", name: name.trim(), description }, 15_000);
      return json.success ? ok(json.data) : fail(null, json);
    } catch (e) { return fail(null, e); }
  },
  async deletePlaylist(idValue: number): Promise<ServiceResult<null>> {
    try {
      if (APP_INTERNAL) { appLocalStore.deletePlaylist(idValue); return ok(null); }
      const json = await post<{ success: boolean; error?: string; code?: string }>(API.user, { action: "delete_playlist", playlistId: idValue }, 15_000);
      return json.success ? ok(null) : fail(null, json);
    } catch (e) { return fail(null, e); }
  },
  async playlistDetail(idValue: number): Promise<ServiceResult<any | null>> {
    try {
      if (APP_INTERNAL) { const item = appLocalStore.playlist(idValue); return item ? ok({ ...item, trackCount: item.tracks.length }) : fail(null, "歌单不存在"); }
      const json = await request<{ success: boolean; data?: unknown; error?: string; code?: string }>(`${API.user}?type=playlistDetail&playlistId=${idValue}`, { timeoutMs: 15_000 });
      return json.success ? ok(json.data ?? null) : fail(null, json);
    } catch (e) { return fail(null, e); }
  },
  async removeFromPlaylist(idValue: number, trackId: string, platform?: string): Promise<ServiceResult<null>> {
    try {
      if (APP_INTERNAL) { appLocalStore.removeFromPlaylist(idValue, trackId, platform); return ok(null); }
      const json = await post<{ success: boolean; error?: string; code?: string }>(API.user, { action: "remove_from_playlist", playlistId: idValue, trackId, platform }, 15_000);
      return json.success ? ok(null) : fail(null, json);
    } catch (e) { return fail(null, e); }
  },
  async addToPlaylist(idValue: number, track: RawPlatformTrack): Promise<ServiceResult<{ added: boolean }>> {
    try {
      if (APP_INTERNAL) return appLocalStore.playlist(idValue) ? ok({ added: appLocalStore.addToPlaylist(idValue, track) }) : fail({ added: false }, "歌单不存在");
      const json = await post<{ success: boolean; added?: boolean; error?: string; code?: string }>(API.user, { action: "add_to_playlist", playlistId: idValue, track }, 15_000);
      return json.success ? ok({ added: json.added !== false }) : fail({ added: false }, json);
    } catch (e) { return fail({ added: false }, e); }
  },

  /** 收藏的榜单歌单列表 */
  async favoritePlaylists(): Promise<ServiceResult<FavoritePlaylistRow[]>> {
    const empty: FavoritePlaylistRow[] = [];
    if (APP_INTERNAL) return ok(appLocalStore.favoritePlaylists());
    try {
      const json = await request<{ success: boolean; data?: FavoritePlaylistRow[]; error?: string }>(
        `${API.user}?type=favoritePlaylists`,
        { timeoutMs: 15_000 }
      );
      return json.success ? ok(json.data ?? empty) : fail(empty, json);
    } catch (e) {
      return fail(empty, e);
    }
  },

  /** 收藏/取消收藏榜单歌单 */
  async toggleFavoritePlaylist(chart: {
    platform: string;
    sourceId: string;
    name: string;
    cover?: string | null;
    description?: string | null;
    updateFreq?: string | null;
  }): Promise<ServiceResult<{ favorited: boolean } | null>> {
    if (APP_INTERNAL) return localResult<{ favorited: boolean } | null>(null, () => ({ favorited: appLocalStore.toggleFavoritePlaylist(chart) }));
    try {
      const json = await post<{ success: boolean; favorited?: boolean; error?: string; code?: string }>(
        API.user,
        { action: "toggle_favorite_playlist", ...chart },
        15_000
      );
      // 同 toggleFavorite：透传整个响应，保住 401 的结构化 AUTH_REQUIRED
      return json.success ? ok({ favorited: !!json.favorited }) : fail(null, json);
    } catch (e) {
      return fail(null, e);
    }
  },
};

export interface FavoritePlaylistRow {
  id: number;
  platform: string;
  sourceId: string;
  name: string;
  cover: string | null;
  description: string | null;
  updateFreq: string | null;
  createdAt: string;
}

/** 最近播放 / 最爱听的分页结果（totalPlays 仅在最爱听模式有意义） */
export interface HistoryPage {
  rows: unknown[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  totalPlays: number;
}
