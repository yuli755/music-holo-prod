"use client";

/**
 * Music Holo · 应用编排层
 * ------------------------------------------------------------------
 * 本文件只负责「组合」：状态来自 hooks、UI 来自组件库与 feature 模块。
 * 所有业务逻辑、API 调用、错误处理均下沉至 hooks / services / lib。
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Disc3, Eraser, Heart, History, ListPlus, Play, PlayCircle, Users, ChevronDown, RefreshCcw, ChevronRight, ListMusic, CheckSquare } from "lucide-react";
import BackToTop from "@/components/BackToTop";
import HoloImage from "@/components/netease/HoloImage";
import { isAppRuntime, readLocalAuth, appFetch, readNetworkState } from "@/lib/appRuntime";
import { decideQuality } from "@/lib/networkQuality";
import { catalogService, libraryService, playlistImportService } from "@/lib/services";

import type { CustomSourceScript, RawPlatformTrack } from "@/types/music";
import { PLATFORM_MAP, toMusicInfo, trackKey, type PlatformId, type QualityKey } from "@/lib/platforms";
import {
  HISTORY_MODE,
  HISTORY_TEXT,
  HISTORY_WINDOW,
  LIMIT,
  MESSAGE,
  VIEW_META,
  type ViewKey,
} from "@/lib/constants";
import { sourceService } from "@/lib/services";
import { loadSession, loadSettings, saveSession, saveSettings, useSettings, type HoloThemeId } from "@/lib/settings";
import { setEqPreset } from "@/lib/audioEq";
import { fetchSimilarTracks } from "@/lib/similarTracks";

import { useToast } from "@/hooks/useToast";
import { useViewTransition } from "@/hooks/useViewTransition";
import { useViewScrollMemory } from "@/hooks/useViewScrollMemory";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import PullRefreshIndicator from "@/components/ui/PullRefreshIndicator";
import { useCatalog } from "@/hooks/useCatalog";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useLibrary } from "@/hooks/useLibrary";
import { usePlayer } from "@/hooks/usePlayer";
import { useNativeBackground, useNativeMediaCommands, useNativeOverlayLyric, useNativePiP, requestNativeOverlayPermission, useServerUrlSelfHeal } from "@/hooks/useNativeBackground";
import { FLOATING_COLOR_STYLES } from "@/lib/floatingLyric";
import { applyOverlayWriteback, OVERLAY_SET_PREFIX } from "@/lib/overlayWriteback";
import { resolveMediaCommandAction } from "@/lib/mediaCommand";

import { Alert, Button, EmptyState, SectionHeader, SegmentedControl, Surface, Toast } from "@/components/ui";
import NeteaseHeader, { type SubNavItem } from "@/components/netease/NeteaseHeader";
import SyncStatusBadge from "@/components/SyncStatusBadge";
import PlatformTabs from "@/components/features/PlatformTabs";
import { MeView, SettingsPage } from "@/components/features/ViewPages";
import TrackList from "@/components/netease/TrackList";
import PagerBar from "@/components/netease/PagerBar";
import ChartTabs from "@/components/netease/ChartTabs";
import PersonalizedRecs from "@/components/netease/PersonalizedRecs";
import HoloCarouselBanner from "@/components/netease/HoloCarouselBanner";
import ChannelQuickNav, { type QuickEntryId } from "@/components/netease/ChannelQuickNav";
import StyleChannels, { STYLE_CHANNELS, type StyleTag } from "@/components/netease/StyleChannels";
import RadarAndRoaming, { DailyBlogCard } from "@/components/netease/RadarAndRoaming";
import { SimilarDiscover, StyleGuess, RecommendedPlaylistRail } from "@/components/netease/DiscoverExtras";
import { PlaylistDetail, PlaylistListPanel } from "@/components/netease/PlaylistPanel";
import PlaylistSquare, { PublicPlaylistDetail, type SquarePlaylist } from "@/components/netease/PlaylistSquare";
import ArtistSquare from "@/components/netease/ArtistSquare";
import StyleSquare from "@/components/netease/StyleSquare";
import PlaylistPicker from "@/components/netease/PlaylistPicker";
import TrackActionSheet from "@/components/netease/TrackActionSheet";
import ArtistHeader from "@/components/netease/ArtistHeader";
import PlayerBar from "@/components/netease/PlayerBar";
import LyricStage from "@/components/netease/LyricStage";
import QueueDrawer from "@/components/QueueDrawer";
import SourceHubDrawer from "@/components/netease/SourceHubDrawer";
import AuditionBench from "@/components/netease/AuditionBench";
import ResolveDiagnosticsModal from "@/components/ResolveDiagnosticsModal";
import { HOLO_THEMES } from "@/components/netease/HoloThemeSwitch";
import FloatingLyric from "@/components/netease/FloatingLyric";
import MobileBottomNav from "@/components/netease/MobileBottomNav";
import AuthModal from "@/components/netease/AuthModal";
import StageProbe from "@/components/dev/StageProbe";
import ColorSchemeSync from "@/components/ColorSchemeSync";

/**
 * 视图切换方向（供过渡动画选前进 / 返回两种滑向）。
 *
 * 按导航深度排序：发现/音乐库是浅层，个人中心、搜索、歌手、详情是深层；
 * 序号变大 = 往深里走（内容从左滑入），变小 = 返回（从右滑入）。
 * 放在模块级：它是纯常量，放进组件会让 useEffect 依赖表里多一个不稳定引用。
 */
const VIEW_DEPTH: Record<ViewKey, number> = {
  discover: 0,
  library: 0,
  settings: 1,
  me: 1,
  search: 2,
  favorites: 3,
  history: 3,
  artist: 3,
};

export default function MusicHoloApp() {
  /* ======================= 基础设施 ======================= */
  const { toast, notify } = useToast();
  /** 全局偏好（含悬浮歌词 / 歌词页配置）：设置中心改动后各处实时同步 */
  const [appSettings] = useSettings();
  /**
   * 均衡器预设 → Web Audio 链路。
   * 设置中心里切预设写 localStorage 后由这里转发给音频模块；
   * 若音频链路尚未建立（未播放过），设置会先记录在模块里，
   * 下次建链时自动继承，不会出现"先调音后播放却没生效"。
   */
  useEffect(() => {
    setEqPreset(appSettings.eqPreset);
  }, [appSettings.eqPreset]);
  // 开发校验辅助：?view=... 直达指定视图（如 settings），便于无头浏览器检验，生产路径不受影响
  const [bootView] = useState<ViewKey | null>(() =>
    typeof window === "undefined" ? null : (new URLSearchParams(window.location.search).get("view") as ViewKey | null)
  );

  /**
   * 是否运行在安卓 App 壳内（Capacitor 原生 WebView）。
   * 只有原生环境才渲染「桌面歌词」这类依赖系统悬浮窗的功能按钮：
   * 浏览器里既没有 SYSTEM_ALERT_WINDOW，也没有对应的原生插件。
   *
   * 初始值必须是 false（与服务端渲染一致），否则会重演 #418 水合不一致。
   */
  const [isNativeApp, setIsNativeApp] = useState(false);
  /** 原生平台标识（Capacitor.getPlatform()）：PiP 仅 Android 支持 */
  const [nativePlatform, setNativePlatform] = useState("web");
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const mod = await import("@capacitor/core");
        const native = !!mod?.Capacitor?.isNativePlatform?.();
        if (alive && native) {
          setIsNativeApp(true);
          const platform = mod?.Capacitor?.getPlatform?.() ?? "web";
          if (alive && typeof platform === "string") setNativePlatform(platform);
        }
      } catch {
        /* 浏览器环境：保持 web */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* ======================= 视图状态（左右侧栏已退役，IA 全部收敛到顶栏） ======================= */
  const [openPlaylistId, setOpenPlaylistId] = useState<number | null>(null);
  const [openPublicPlaylist, setOpenPublicPlaylist] = useState<SquarePlaylist | null>(null);
  const [playlistCount, setPlaylistCount] = useState(0);
  const [playlistTarget, setPlaylistTarget] = useState<RawPlatformTrack | null>(null);
  /** 列表行「更多」目标：打开统一歌曲操作面板（对标网易云/QQ 列表行的 ⋮ 入口） */
  const [trackMenuTarget, setTrackMenuTarget] = useState<RawPlatformTrack | null>(null);
  /** 多选编辑模式（对标 10 号稿高保「多选编辑」规格）：顶栏进入，批量条执行后退出 */
  const [multiSelectEnabled, setMultiSelectEnabled] = useState(false);
  /** 多选模式下已勾选的曲目键集合（platformId::id） */
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  /** 批量加入歌单的目标曲目数组（单首时为单元素数组，多选时为全部勾选曲目） */
  const [batchPlaylistTracks, setBatchPlaylistTracks] = useState<RawPlatformTrack[]>([]);
  /**
   * 悬浮歌词开关：从 appSettings 派生，不要 useState(() => loadSettings()...)。
   * 后者会在「客户端首帧」读到 localStorage，而 SSR 输出的是默认值 ——
   * 两边文本/节点不一致就会触发 React #418 水合错误（正是控制台那条
   * text 节点报错的来源）。useSettings 内部用 useSyncExternalStore 提供了
   * 服务端快照，水合首帧与 SSR 必然一致，水合完成后再自动更新为真值。
   */
  const floatingLyricPref = appSettings.floatingLyric ?? false;
  /**
   * 页面浮层与桌面小窗必须互斥，不能同时显示两套歌词。
   * ------------------------------------------------------------------
   * 这两个通道本来是两件东西：
   *   · 页面浮层  → Web DOM，只在 App 内可见
   *   · 桌面小窗  → 原生 APPLICATION_OVERLAY，能盖到微信/桌面之上
   * 但桌面小窗在 App 内同样可见，两者一起开就会在同一块屏幕上叠出
   * 两层歌词（用户实测反馈："发现悬浮弹窗有两个"）。
   *
   * 解法：桌面小窗优先级更高——它开着时页面浮层自动让位。
   * 用户其实只需要一套歌词，区别只是「要不要跨应用」。
   */
  const overlayLyricOn = isNativeApp && (appSettings.floating.overlayLyric ?? false);
  const floatingLyric = floatingLyricPref && !overlayLyricOn;
  /** 昵称：同上，派生自 appSettings（登录成功后由 saveSettings writes 进来） */
  const nickname = appSettings.nickname || "音乐旅人";
  const [heartbeatMode, setHeartbeatMode] = useState(false);
  const heartbeatTimer = useRef<number | null>(null);
  const [sleepMinutes, setSleepMinutes] = useState(0);
  /** 页面切走前的最后可见时间：用于判定「后台播放中断」是否值得强制重连 */
  const hiddenAtRef = useRef(0);
  /** 后台掉线自愈：同一次后台期间只重连一次，避免来回抽动 */
  const revivedRef = useRef(false);
  /** 播放状态的引用：供 usePlayer 的 deps 回调读取（player 定义在其后） */
  const playingRef = useRef(false);
  /** 系统媒体控件歌词的引用：同上，player 需要同步取值 */
  const mediaLyricRef = useRef<{ current: string; next: string; lines: 1 | 2 }>({
    current: "",
    next: "",
    lines: 2,
  });
  /* ======================= 偏好与主题 =======================
   * 一律从 appSettings 派生（理由见上方 nickname/floatingLyric 注释：
   * 首帧直接读 localStorage 会与 SSR 文本不一致，触发 React #418）。
   * refs 只给 player 的回调读「最新值」，用下方的同步 effect 跟随。 */
  const visualTheme = appSettings.visualTheme || "crimson";
  /** 明暗外观：system / light / dark，由 ColorSchemeSync 落到 <html> 上 */
  const colorScheme = appSettings.colorScheme || "system";
  const strategy = appSettings.strategy || "auto";
  const publicFallback = appSettings.publicFallback ?? true;
  const strategyRef = useRef<"single" | "auto">(strategy);
  const publicFallbackRef = useRef<boolean>(publicFallback);
  useEffect(() => {
    strategyRef.current = strategy;
    publicFallbackRef.current = publicFallback;
  }, [strategy, publicFallback]);
  const activeTheme = HOLO_THEMES.find((t) => t.id === visualTheme) ?? HOLO_THEMES[0];

  /* ======================= 音源 ======================= */
  const [sources, setSources] = useState<CustomSourceScript[]>([]);
  const [activeSource, setActiveSource] = useState<CustomSourceScript | null>(null);
  const activeSourceRef = useRef<CustomSourceScript | null>(null);

  const [loadSourcesTick, setLoadSourcesTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await sourceService.list();
      if (cancelled) return;
      if (!res.ok) {
        notify("err", res.error?.title ?? "音源列表加载失败");
        return;
      }
      setSources(res.data);
      const act = res.data.find((s) => s.enabled) ?? res.data[0] ?? null;
      setActiveSource(act);
      activeSourceRef.current = act;
    })();
    return () => {
      cancelled = true;
    };
  }, [notify, loadSourcesTick]);

  const loadSources = useCallback(async () => {
    setLoadSourcesTick((t) => t + 1);
  }, []);

  /* ======================= 领域内核 ======================= */
  // 登录弹窗开关（供下方收藏 401 引导与设置中心/头部入口共用）
  const [authModalOpen, setAuthModalOpen] = useState(false);
  /** 管理员临时重置链接 token；仅存在内存中，并立即从地址栏移除。 */
  const [passwordResetToken, setPasswordResetToken] = useState<string | null>(null);
  const catalog = useCatalog(notify);
  /** 在线状态：断网时给出全局提示，避免用户把「没网」误判成「产品坏了」 */
  const isOnline = useOnlineStatus();

  /**
   * 目录缓存落盘时机。
   *
   * 缓存写回做了 800ms 防抖（避免每次搜索都序列化整个缓存）；
   * 页面转入后台或关闭前必须立刻落盘，否则这段时间的更新会丢。
   * App 内 WebView 切后台只触发 visibilitychange，pagehide 不一定来。
   */
  useEffect(() => {
    const flush = () => {
      void import("@/lib/catalogCache").then((m) => m.flushCatalogCache());
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  /** 下拉刷新：榜单域刷当前平台榜单，搜索域按当前关键词重跑 */
  const refreshFromPull = useCallback(async () => {
    if (catalog.view === "search") {
      await catalog.search(catalog.keyword);
      return;
    }
    await catalog.loadCharts(catalog.platform);
  }, [catalog]);
  const pullRefreshEnabled =
    catalog.view === "discover" || catalog.view === "library" || catalog.view === "search";
  const { pull: pullDistance, refreshing: pullRefreshing } = usePullToRefresh(
    refreshFromPull,
    pullRefreshEnabled
  );
  // 未登录点心形/收藏歌单时（后端 401 AUTH_REQUIRED）直接拉起登录弹窗，
  // 而不是弹「未知错误」（UI 功能矩阵实测缺陷；setter 恒稳定，空依赖安全）
  const openAuthModal = useCallback(() => setAuthModalOpen(true), []);
  const library = useLibrary(notify, openAuthModal);

  // 开发校验辅助：挂载后应用 ?view= 直达（不改任何生产逻辑）
  useEffect(() => {
    if (bootView && catalog.view !== bootView) catalog.changeView(bootView, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const displayTracks = useMemo(() => {
    if (catalog.view === "favorites") return library.favorites;
    // 最近播放：时间线（分页流水，同一首歌可多次出现） / 最爱听（累计播放次数排行）
    if (catalog.view === "history") {
      return library.historyMode === HISTORY_MODE.top ? library.topTracks : library.history;
    }
    if (catalog.view === "artist") return catalog.artistTab.albumId ? catalog.albumTracks : (catalog.artist?.hotSongs ?? []);
    return catalog.listTracks;
  }, [catalog.view, catalog.listTracks, catalog.artist, catalog.artistTab, catalog.albumTracks, library.favorites, library.history, library.topTracks, library.historyMode]);

  const displayRef = useRef<RawPlatformTrack[]>([]);
  const getHeartbeatTrackRef = useRef<() => RawPlatformTrack | null>(() => null);

  const getHeartbeatTrack = useCallback((): RawPlatformTrack | null => {
    const favs = library.favorites;
    const history = library.history;
    const pool = favs.length > 0 ? favs : history.length > 0 ? history : catalog.listTracks;
    if (!pool.length) return null;

    // 提取用户最喜爱的歌手与心动音乐基因
    const artistCounts: Record<string, number> = {};
    for (const t of favs.length > 0 ? favs : history) {
      for (const a of t.artists) {
        if (a.name) artistCounts[a.name] = (artistCounts[a.name] || 0) + 1;
      }
    }
    const topArtists = Object.entries(artistCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name]) => name);

    // 智能配比：60% 探索与用户心动歌手/风格匹配的新歌，40% 回溯收藏心动经典
    const isDiscovery = Math.random() < 0.6;
    if (isDiscovery && topArtists.length > 0) {
      const matched = catalog.listTracks.filter((t) =>
        t.artists.some((a) => topArtists.includes(a.name))
      );
      if (matched.length > 0) {
        return matched[Math.floor(Math.random() * matched.length)];
      }
    }

    return pool[Math.floor(Math.random() * pool.length)];
  }, [library.favorites, library.history, catalog.listTracks]);

  useEffect(() => {
    activeSourceRef.current = activeSource;
    displayRef.current = displayTracks;
    getHeartbeatTrackRef.current = getHeartbeatTrack;
  }, [activeSource, displayTracks, getHeartbeatTrack]);

  const player = usePlayer({
    notify,
    getSourceId: () => activeSourceRef.current?.id ?? null,
    getStrategy: () => strategyRef.current,
    getPublicFallback: () => publicFallbackRef.current,
    getFallbackList: () => displayRef.current,
    getHeartbeatTrack: () => getHeartbeatTrackRef.current(),
    // 曲目真正播出声音后：就地更新最近播放与播放次数（不整页重拉，避免列表跳动）
    onHistoryRecorded: ({ track, merged, playCount }) => {
      library.applyPlayRecord({ track, merged, playCount });
    },
    // 后台（页面被冻结）时把自动切歌节流到每 autoSkipSec 秒一首；
    // 否则定时器被系统秒回，整队列会在用户看不见时飞快空转掉
    getAutoSkipDelayMs: () => {
      const sec = appSettings.floating.autoSkipSec ?? LIMIT.autoSkipDefaultSec;
      return sec > 0 ? sec * 1000 : 0;
    },
    // 「刚切到后台不久 + 播放已停滞」才判定为掉线，避免误杀正常播放。
    // player 在本行之后才定义，故用 ref 取最新播放状态。
    isPlaybackStalled: () =>
      Date.now() - hiddenAtRef.current < LIMIT.stallWindowMs && !playingRef.current,
    // 系统媒体控件（锁屏 / 通知栏）要显示的歌词：由播放器统一刷新，页面只负责取当前行
    getMediaLyric: () => ({
      current: mediaLyricRef.current.current,
      next: mediaLyricRef.current.next,
      lines: mediaLyricRef.current.lines,
    }),
    // 队列播完自动续播相似歌曲：设置每次现读（切开关即时生效），
    // 推荐失败返回空数组，播放器会回落为顺序循环。
    shouldAutoContinue: () => loadSettings().autoContinue !== false,
    getSimilarTracks: (seed) => fetchSimilarTracks(seed, 3),
  });

  /* ======================= 弹层 ======================= */
  const [queueOpen, setQueueOpen] = useState(false);
  // 开发校验辅助：?stage=1 直开全屏歌词舞台（便于无头浏览器截图/DOM 检查），生产路径不受影响。
  // 必须在挂载后的 effect 里读 URL：在 useState 初始化器里读会产生水合不一致
  // （服务端无 window 恒为 false，客户端首帧为 true），React 水合失败后整页降级，
  // 头less环境里表现为舞台永远打不开、按钮点了没反应。
  const [stageOpen, setStageOpen] = useState(false);
  /** 舞台开合走 View Transition：播放条封面「长到」全屏歌词页（不支持时静默降级） */
  const runViewTransition = useViewTransition();
  const openStageWithTransition = useCallback(() => runViewTransition(() => setStageOpen(true)), [runViewTransition]);
  const closeStageWithTransition = useCallback(() => runViewTransition(() => setStageOpen(false)), [runViewTransition]);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("stage") !== "1") return;
    // 延迟一轮再开：与 LyricStage 的收合动画同一模式，避免在 effect 体内同步 setState
    const t = globalThis.setTimeout(() => setStageOpen(true), 0);
    return () => globalThis.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (isAppRuntime) return;
    const token = new URLSearchParams(window.location.search).get("passwordReset");
    if (!token) return;
    // 从地址栏移除一次性 token，避免留在浏览器历史/截图/Referer 中。
    const url = new URL(window.location.href);
    url.searchParams.delete("passwordReset");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    const timer = globalThis.setTimeout(() => {
      setPasswordResetToken(token);
      setAuthModalOpen(true);
    }, 0);
    return () => globalThis.clearTimeout(timer);
  }, []);
  const [hubOpen, setHubOpen] = useState(false);
  const [benchOpen, setBenchOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  /** 搜索无结果平台原因展开/折叠状态 */
  const [showUnavailableDetails, setShowUnavailableDetails] = useState(false);
  /** 收藏的歌单列表展开/折叠状态（超过 6 个时默认折叠） */
  const [favPlaylistsExpanded, setFavPlaylistsExpanded] = useState(false);
  const [authUser, setAuthUser] = useState<{
    id: number;
    username: string;
    displayName?: string | null;
    avatar?: string | null;
    isAdmin?: boolean;
  } | null>(null);

  useEffect(() => {
    if (isAppRuntime) {
      const local = readLocalAuth();
      // 这里刻意在 effect 里同步 setState：登录态只存在于 localStorage（客户端），
      // 静态导出的 HTML 预渲染时读到的是未登录。改成 useState 惰性初始化会让
      // App 内已登录用户的首次客户端渲染与预渲染 HTML 不一致（hydration mismatch）。
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 客户端专属状态初始化，惰性初始化会造成 hydration 不一致
      if (local.authenticated && local.user) { setAuthUser(local.user); saveSettings({ nickname: local.user.displayName || local.user.username }); }
      return;
    }
    appFetch("/api/auth").then((r) => r.json()).then((j) => { if (j.success && j.data) { setAuthUser(j.data); const name = j.data.displayName || j.data.username; if (name) saveSettings({ nickname: name }); } }).catch(() => {});
  }, []);

  const handleAuthSuccess = useCallback((u: { id: number; username: string; displayName?: string | null; isAdmin?: boolean }) => {
    setAuthUser(u);
    const name = u.displayName || u.username;
    if (name) {
      saveSettings({ nickname: name });
    }
    notify("ok", `欢迎回来，${name}`);
    void library.loadFavorites();
    void library.loadHistory();
    void library.loadPlaylists();
    void library.loadFavoritePlaylists();
  }, [library, notify]);

  const handleLogout = useCallback(async () => {
    try {
      const response = await appFetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) });
      const result = await response.json();
      if (!response.ok || !result.success) { notify("err", result.error || "退出失败，请重试"); return; }
    } catch { notify("err", "退出失败，请检查网络后重试"); return; }
    setAuthUser(null);
    notify("info", "已退出登录");
    void library.loadFavorites();
    void library.loadHistory();
    void library.loadPlaylists();
    void library.loadFavoritePlaylists();
  }, [library, notify]);

  /* ======================= 派生数据 ======================= */
  const currentKey = player.currentTrack
    ? trackKey(player.currentTrack.platform, player.currentTrack.id)
    : undefined;
  const isCurrentFav = !!currentKey && library.favKeys.has(currentKey);
  const pMeta = PLATFORM_MAP[catalog.platform];
  const sourceName = activeSource?.name ?? "内置直链源";
  // 可解析判定 = 全部音源（含未激活）声明平台的并集 ∪ 内置源；
  // auto 模式候选链会遍历所有声明支持的源，绿点应反映真实解析覆盖面而非仅激活源
  const parseSupport = useMemo(() => {
    const set = new Set<string>(["netease"]);
    sources.forEach((s) => (s.supportedPlatforms ?? []).forEach((p) => set.add(p)));
    return set;
  }, [sources]);
  const sourceSupports = useCallback((p: PlatformId) => parseSupport.has(p), [parseSupport]);

  const artistStats = useMemo(() => {
    const m = new Map<string, number>();
    displayTracks.forEach((t) => t.artists.forEach((a) => m.set(a.name, (m.get(a.name) ?? 0) + 1)));
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [displayTracks]);

  /* 相似发现的种子与候选池：当前播放 > 最近播放 > 收藏 > 热榜第一首 */
  const similarPool = useMemo(() => {
    const seen = new Set<string>();
    const merged: RawPlatformTrack[] = [];
    [...library.favorites, ...library.history, ...catalog.listTracks].forEach((t) => {
      const k = `${t.platformId}:${t.id}`;
      if (!seen.has(k)) {
        seen.add(k);
        merged.push(t);
      }
    });
    return merged;
  }, [library.favorites, library.history, catalog.listTracks]);

  const similarSeed = useMemo<RawPlatformTrack | null>(() => {
    if (player.currentTrack && currentKey) {
      const found = similarPool.find((t) => trackKey(t.platformId, t.id) === currentKey);
      if (found) return found;
    }
    return library.history[0] ?? library.favorites[0] ?? catalog.listTracks[0] ?? null;
  }, [player.currentTrack, currentKey, similarPool, library.history, library.favorites, catalog.listTracks]);

  /* 最常听艺人（口味信号，用于「猜你喜欢风格」理由文案） */
  const topArtistName = useMemo<string | null>(() => {
    const m = new Map<string, number>();
    [...library.favorites, ...library.history].forEach((t) =>
      t.artists.forEach((a) => a.name && m.set(a.name, (m.get(a.name) ?? 0) + 1))
    );
    const top = Array.from(m.entries()).sort((a, b) => b[1] - a[1])[0];
    return top ? top[0] : null;
  }, [library.favorites, library.history]);

  const meta = VIEW_META[catalog.view];
  const activeChartName = catalog.charts.find((c) => c.id === catalog.activeChartId)?.name;
  const sectionTitle =
    catalog.view === "discover"
      ? "推荐 · 发现音乐"
      : catalog.view === "library"
      ? activeChartName ?? `${pMeta.name} · ${meta.title}`
      : catalog.view === "search"
      ? `${catalog.searchScope === "all" ? "全平台" : PLATFORM_MAP[catalog.searchScope].name}${meta.title}「${catalog.submittedKeyword || "…"}」`
      : catalog.view === "artist"
      ? `${catalog.artist?.name ?? "歌手"} · ${meta.title}`
      : meta.title;
  const sectionHint =
    catalog.view === "discover"
      ? "每天更新的专属推荐 · 全部基于你的收听信号"
      : catalog.view === "library"
      ? `共 ${catalog.listTracks.length} 首 · ${pMeta.name}官方榜单实时数据${catalog.chartCached ? "（缓存）" : ""}`
      : catalog.view === "search"
      ? `共 ${catalog.listTracks.length} 条结果 · ${
          catalog.cachedPlatforms.length ? "部分平台使用本机缓存" : "全部来自平台实时接口"
        }`
      : catalog.view === "favorites"
      ? `共 ${library.favorites.length} 首收藏`
      : catalog.view === "artist"
      ? `网易云歌手热门 ${catalog.artist?.hotSongs.length ?? 0} 首`
      : library.historyMode === HISTORY_MODE.top
      ? HISTORY_TEXT.top(HISTORY_TEXT.windowLabel(library.historyWindow), library.historyTotal, library.historyTotalPlays)
      : HISTORY_TEXT.timeline(
          HISTORY_TEXT.windowLabel(library.historyWindow),
          library.historyTotal,
          library.historyPage,
          library.historyTotalPages
        );

  const unavailableSearch = Object.entries(catalog.searchErrors).filter(
    ([id]) => PLATFORM_MAP[id as PlatformId]
  );

  /* ======================= 行为 =======================
   * 只写存储，派生值随 useSettings 广播自动更新；refs 由上面的 effect 同步。 */
  const changeTheme = (next: HoloThemeId) => {
    saveSettings({ visualTheme: next });
    if (typeof document !== "undefined") document.documentElement.dataset.holoTheme = next;
    notify("ok", MESSAGE.themeChanged(HOLO_THEMES.find((t) => t.id === next)?.name ?? next));
  };

  /* 明暗外观：写入存储后由 ColorSchemeSync 立刻落到 <html>，
     不在这里直接改 DOM —— 免得两处逻辑分叉。 */
  const changeColorScheme = (next: "system" | "light" | "dark") => {
    saveSettings({ colorScheme: next });
  };

  const changeStrategy = (s: "single" | "auto") => {
    saveSettings({ strategy: s });
  };

  const changePublicFallback = (v: boolean) => {
    saveSettings({ publicFallback: v });
    notify("info", v ? MESSAGE.fallbackOn : MESSAGE.fallbackOff);
  };

  const playTrack = (t: RawPlatformTrack, addToQueue = true) =>
    void player.play(t, { addToQueue });

  const playAll = () => {
    if (!displayTracks.length) return;
    player.setQueue(displayTracks);
    void player.play(displayTracks[0], { addToQueue: false });
  };

  const addToQueue = (t: RawPlatformTrack) =>
    player.setQueue((prev) =>
      prev.some((x) => x.id === t.id && x.platformId === t.platformId) ? prev : [...prev, t]
    );

  /* ================= 多选编辑（10 号稿高保规格：选择歌曲 → 勾选 → 批量条） ================= */
  /** 进入/退出多选：切换时清空已选，避免残留上一批勾选 */
  const enterMultiSelect = () => {
    setMultiSelectEnabled(true);
    setSelectedKeys(new Set());
  };
  const exitMultiSelect = () => {
    setMultiSelectEnabled(false);
    setSelectedKeys(new Set());
  };
  const toggleSelect = (t: RawPlatformTrack) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      const key = trackKey(t.platformId, t.id);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  /** 全选/取消全选：作用于当前列表全部曲目 */
  const toggleSelectAll = (selectAll: boolean) => {
    setSelectedKeys(selectAll ? new Set(displayTracks.map((t) => trackKey(t.platformId, t.id))) : new Set());
  };
  /** 批量加入队列：与单首 addToQueue 同去重语义，逐首合并 */
  const batchAddQueue = (tracks: RawPlatformTrack[]) => {
    const fresh = tracks.filter(
      (t) => !player.queue.some((x) => x.id === t.id && x.platformId === t.platformId)
    );
    if (fresh.length) {
      player.setQueue((prev) => [...prev, ...fresh]);
      notify("ok", `已将 ${fresh.length} 首加入队列`);
    } else {
      notify("info", "所选歌曲已在队列中");
    }
  };
  /** 批量删除：收藏视图从收藏移除；历史视图从播放历史移除；其余视图提示无意义 */
  const batchDelete = (tracks: RawPlatformTrack[]) => {
    if (!tracks.length) return;
    if (catalog.view === "favorites") {
      tracks.forEach((t) => void library.toggleFavorite(t));
      notify("ok", `已从收藏移除 ${tracks.length} 首`);
      exitMultiSelect();
      return;
    }
    if (catalog.view === "history") {
      void library.removeHistory(tracks).then((result) => {
        if (result.ok) exitMultiSelect();
      });
      return;
    }
    notify("info", "当前视图不支持删除曲目");
  };

  const switchView = (v: ViewKey) =>
    catalog.changeView(v, library.loadFavorites, () =>
      // 进入最近播放时沿用当前选中的统计窗口与视图模式，避免切页后口径被重置
      library.loadHistory(library.historyMode, 1, library.historyWindow)
    );

  const [viewDir, setViewDir] = useState<"forward" | "back">("forward");
  const prevViewRef = useRef<ViewKey>(catalog.view);
  useEffect(() => {
    const prev = prevViewRef.current;
    if (prev === catalog.view) return;
    prevViewRef.current = catalog.view;
    setViewDir(VIEW_DEPTH[catalog.view] >= VIEW_DEPTH[prev] ? "forward" : "back");
  }, [catalog.view]);
  /** 返回列表时还原滚动位置（网易云手感基线） */
  useViewScrollMemory(catalog.view, VIEW_DEPTH[catalog.view]);

  /** 设置中心小节定位：歌词舞台直达「外观」，页面/系统悬浮歌词直达「歌词」；
      开发校验可用 ?view=settings&section=<id> 直达指定小节 */
  const [settingsFocus, setSettingsFocus] = useState<{
    id: "appearance" | "playback" | "lyrics" | "source" | "account" | "about";
    nonce: number;
  } | null>(() => {
    if (typeof window === "undefined") return null;
    const sec = new URLSearchParams(window.location.search).get("section");
    return sec === "playback" || sec === "appearance" || sec === "lyrics" || sec === "source" || sec === "account" || sec === "about"
      ? { id: sec, nonce: 0 }
      : null;
  });
  const openSettingsSection = (id: "appearance" | "playback" | "lyrics" | "source" | "account" | "about") => {
    setSettingsFocus({ id, nonce: Date.now() });
    switchView("settings");
    setStageOpen(false);
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 60);
  };

  /* 顶栏二级导航：discover 域子项 → 资源域直达；library 域子项 → 榜单切换（对标网易云二级导航） */
  const [activeSub, setActiveSub] = useState<string>("recs");
  /** 资源域直达：排行榜/风格/歌手/歌单广场一站式直达 */
  const goToResource = (id: "charts" | "style" | "playlists" | "artists") => {
    setOpenPlaylistId(null);
    setOpenPublicPlaylist(null);
    if (id === "playlists") {
      switchView("discover");
      setActiveSub("playlists-entry");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (id === "artists") {
      switchView("discover");
      setActiveSub("artists-entry");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (id === "style") {
      switchView("discover");
      setActiveSub("style-entry");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const anchorId = "charts-section";
    switchView("library");
    window.setTimeout(
      () => document.getElementById(anchorId)?.scrollIntoView({ behavior: "smooth", block: "start" }),
      140
    );
  };
  const handleSubNav = (id: string) => {
    if (id.startsWith("chart:")) {
      catalog.selectChart(id.slice(6));
      window.setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 80);
      return;
    }
    setActiveSub(id);
    setOpenPublicPlaylist(null);
    if (id === "recs" || id === "playlists-entry" || id === "artists-entry" || id === "style-entry") {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (id === "charts-entry") {
      goToResource("charts");
    }
  };
  const subNav: SubNavItem[] | undefined =
    catalog.view === "discover"
      ? [
          { id: "recs", label: "推荐" },
          { id: "charts-entry", label: "排行榜" },
          { id: "playlists-entry", label: "歌单广场" },
          { id: "artists-entry", label: "歌手" },
          { id: "style-entry", label: "风格" },
        ]
      : catalog.view === "library"
      ? catalog.charts.map((c) => ({ id: `chart:${c.id}`, label: c.name }))
      : undefined;

  /** 主导航切换：清除二级导航残留状态 */
  const navSelect = (v: ViewKey) => {
    setOpenPlaylistId(null);
    setOpenPublicPlaylist(null);
    if (v === "discover") setActiveSub("recs");
    switchView(v);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** 心动模式：根据用户心动偏好、歌手与风格基因智能定制漫游电台 */
  const startHeartbeat = () => {
    const track = getHeartbeatTrack();
    if (!track) {
      notify("info", "暂无足量收听偏好，先去发现页听几首歌吧");
      return;
    }
    player.setPlayMode("heartbeat");
    playTrack(track, true);
    notify("ok", "心动模式已开启：正在根据你的心动歌曲与音乐基因定制漫游电台");
  };

  /* 曲目组合区（榜单/搜索/歌手/收藏/历史/推荐 共用一套列表）。
     对标网易云「内容前置」原则：由各视图在靠近页首的位置渲染，不再压在页尾。 */
  const trackTableBlock: React.ReactNode = (
    <div id="tracks-section" className="scroll-mt-32">
      <SectionHeader
        title={sectionTitle}
        hint={sectionHint}
        accent={pMeta.cssColor}
        className="mb-3 border-b border-[var(--holo-border)] pb-2.5"
        actions={
          <>
            {multiSelectEnabled && (
              <Button variant="ghost" size="xs" icon={CheckSquare} onClick={exitMultiSelect} data-testid="exit-multi-select">
                退出多选
              </Button>
            )}
            {!multiSelectEnabled && displayTracks.length > 0 && (
              <Button variant="ghost" size="xs" icon={CheckSquare} onClick={enterMultiSelect} data-testid="enter-multi-select">
                选择歌曲
              </Button>
            )}
            {displayTracks.length > 0 && (
              <Button variant="ghost" size="xs" icon={PlayCircle} onClick={playAll}>
                播放全部
              </Button>
            )}
            {catalog.view === "history" && (library.history.length > 0 || library.topTracks.length > 0) && (
              <Button variant="ghost" size="xs" icon={Eraser} onClick={() => void library.clearHistory()}>
                清空
              </Button>
            )}
          </>
        }
      />

      {/* 最近播放 / 听歌排行：共用同一套统计口径（窗口 + 跨音源合并同一首歌） */}
      {catalog.view === "history" && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-[175px] sm:w-[200px]">
              <SegmentedControl
                options={[
                  { id: HISTORY_MODE.recent, label: HISTORY_TEXT.tabRecent, title: HISTORY_TEXT.mergingHint },
                  { id: HISTORY_MODE.top, label: HISTORY_TEXT.tabTop, title: HISTORY_TEXT.statsHint },
                ]}
                value={library.historyMode}
                onChange={(m) => void library.switchHistoryMode(m)}
              />
            </div>
            {/* 统计窗口：两个视图保持一致，切换后各自按窗口重新聚合 */}
            <div className="w-[160px] sm:w-[190px]">
              <SegmentedControl
                options={[
                  { id: HISTORY_WINDOW.week, label: "最近一周", title: "统计最近 7 天的播放记录" },
                  { id: HISTORY_WINDOW.month, label: "最近一月", title: "统计最近 30 天的播放记录" },
                ]}
                value={library.historyWindow}
                onChange={(w) => void library.switchHistoryWindow(w)}
              />
            </div>
          </div>
          <span className="hidden text-[11px] text-[var(--holo-text-muted)] md:inline">
            {library.historyMode === HISTORY_MODE.top ? HISTORY_TEXT.statsHint : HISTORY_TEXT.mergingHint}
          </span>
        </div>
      )}

      {/* 专辑曲目加载失败：内联错误 + 就地重试（toast 一闪即逝，页面上必须看得见） */}
      {catalog.view === "artist" && catalog.artistTab.albumId && catalog.albumError && (
        <div
          role="alert"
          className="holo-card mb-3 flex flex-col items-center gap-2 rounded-2xl px-5 py-6 text-center"
        >
          <p className="text-sm font-semibold text-[var(--holo-text-strong)]">专辑曲目加载失败</p>
          <p className="max-w-[420px] text-[11px] leading-relaxed text-[var(--holo-text-muted)]">
            {catalog.albumError}
          </p>
          <Button variant="outline" size="sm" icon={RefreshCcw} onClick={() => catalog.retryAlbum()}>
            重试
          </Button>
        </div>
      )}

      {!catalog.isLoading && displayTracks.length === 0 && !catalog.albumError ? (
        <EmptyState
          icon={Disc3}
          title={meta.emptyText}
          hint={meta.emptyHint}
          className="holo-card rounded-2xl"
          action={
            catalog.view === "favorites" || catalog.view === "history" ? (
              <Button variant="outline" size="sm" icon={ListPlus} onClick={() => switchView("me")}>
                返回个人中心
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <TrackList
            tracks={displayTracks}
            currentKey={currentKey}
            isPlaying={player.isPlaying}
            favKeys={library.favKeys}
            failedKeys={player.failedKeys}
            isLoading={catalog.isLoading}
            showRank={catalog.view === "library" || catalog.view === "search" || catalog.view === "history"}
            showPlayCount={catalog.view === "history"}
            emptyText={meta.emptyText}
            onPlay={(t) => playTrack(t)}
            onArtistClick={(name) => void catalog.openArtist(name)}
            onToggleFav={(t) => void library.toggleFavorite(t)}
            onAddQueue={addToQueue}
            onAddPlaylist={setPlaylistTarget}
            onMore={setTrackMenuTarget}
            multiSelectEnabled={multiSelectEnabled}
            selectedKeys={selectedKeys}
            onToggleSelect={toggleSelect}
            onExitMultiSelect={exitMultiSelect}
            onToggleSelectAll={toggleSelectAll}
            onBatchAddPlaylist={(tracks) => { setPlaylistTarget(tracks[0] ?? null); setBatchPlaylistTracks(tracks); }}
            onBatchAddQueue={batchAddQueue}
            onBatchDelete={batchDelete}
          />

          {/* 最近播放分页：总条数来自服务端，不再被固定条数截断 */}
          {catalog.view === "history" && library.historyMode === HISTORY_MODE.recent && library.historyTotal > 0 && (
            <PagerBar
              className="mt-3"
              page={library.historyPage}
              totalPages={library.historyTotalPages}
              summary={HISTORY_TEXT.timeline(
                HISTORY_TEXT.windowLabel(library.historyWindow),
                library.historyTotal,
                library.historyPage,
                library.historyTotalPages
              )}
              prevLabel={HISTORY_TEXT.prev}
              nextLabel={HISTORY_TEXT.next}
              onPage={(p) => void library.goHistoryPage(p)}
            />
          )}

          {catalog.view === "history" && library.historyMode === HISTORY_MODE.top && library.topTracks.length > 0 && (
            <p className="mt-3 text-xs text-[var(--holo-text-muted)]">
              {HISTORY_TEXT.top(
                HISTORY_TEXT.windowLabel(library.historyWindow),
                library.historyTotal,
                library.historyTotalPlays
              )}
            </p>
          )}
        </>
      )}
    </div>
  );

  /* ======================= 生命周期 ======================= */
  useEffect(() => {
    const saved = loadSettings();
    if (typeof document !== "undefined") document.documentElement.dataset.holoTheme = saved.visualTheme;
    player.applySettings({ volume: saved.volume, playMode: saved.playMode, quality: saved.quality, playbackRate: saved.playbackRate });

    const session = loadSession();
    if (session && session.queue.length > 0) {
      const restored = session.queue as RawPlatformTrack[];
      player.setQueue(restored);
      const last = (session.current as RawPlatformTrack | null) ?? null;
      if (last?.id) player.restoreTrack(last);
      notify("info", MESSAGE.sessionRestored(restored.length));
    }

    /**
     * 冷启动续播
     * ------------------------------------------------------------------
     * 上一次会话若有队列，就顺手把「上次那首 + 上次听到的秒数」准备好，
     * 用户按一下播放键即从这个位置接着听，而不是从整首开头。
     *
     * 为什么不在冷启动时自动出声：现代浏览器（含安卓 WebView）要求
     * 必须由用户手势才能播放，硬自动播会被拒（NotAllowedError），
     * 还会被播放器当成「播放失败」触发自动跳过，反而更糟。
     * 这里延后 1.2s，等歌曲源解析完成后再拉进度。
     */
    const resumeTimer = window.setTimeout(() => {
      if (session && session.queue.length > 0) player.resumeLastSession();
    }, 1200);

    void sourceService.list().then((res) => {
      if (res.ok) {
        setSources(res.data);
        const act = res.data.find((s) => s.enabled) ?? res.data[0] ?? null;
        setActiveSource(act);
        activeSourceRef.current = act;
      }
    });
    void catalog.loadCharts("netease");
    void library.loadFavorites();
    void library.loadHistory(); // 个性化推荐依赖历史信号，冷启动后自动升级为“猜你喜欢”
    void library.loadHistory(HISTORY_MODE.top); // 听歌排行在切页签时直接可用，无需再等一次往返
    void library.loadPlaylists().then(setPlaylistCount);
    void library.loadFavoritePlaylists();
    // 冷启动续播的定时器在组件卸载时必须撤掉，否则会对已卸载的播放器动手
    return () => window.clearTimeout(resumeTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 睡眠定时：到点自动暂停
  useEffect(() => {
    if (!sleepMinutes) return;
    const timer = window.setTimeout(() => {
      if (player.isPlaying) player.toggle();
      setSleepMinutes(0);
      notify("info", "睡眠定时结束，已暂停播放");
    }, sleepMinutes * 60_000);
    return () => window.clearTimeout(timer);
    // player 每次渲染都是新对象，纳入依赖会导致定时器被反复重建；这里只需读取最新的 isPlaying
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sleepMinutes]);

  // 会话快照
  useEffect(() => {
    if (player.queue.length === 0 && !player.currentRaw.current) return;
    saveSession({ queue: player.queue, current: player.currentRaw.current });
  }, [player.queue, player.currentTrack, player.currentRaw]);

  /**
   * 移动端后台保活自愈
   * ------------------------------------------------------------------
   * 息屏 / 切到微信等其它 App 后，浏览器会冻结页面：定时器和网络一起停摆，
   * 播放器可能被系统直接挂起。回到前台时若发现「进度几乎没走」，
   * 说明确实掉线了 —— 这里补一次强制重连，让用户最多听漏十几秒，
   * 而不是回来看到播放条静止在一个不动的秒数上。
   */
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = Date.now();
        revivedRef.current = false; // 新一轮后台，允许下一次自愈
        return;
      }
      const hiddenMs = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : 0;
      const stalled = hiddenMs > 10_000 && !playingRef.current && !!player.currentRaw.current;
      if (stalled && !revivedRef.current) {
        revivedRef.current = true;
        notify("info", "检测到后台播放已中断，正在自动恢复播放…");
        player.toggle();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
    // player 每次渲染都是新对象：只依赖当前曲目，避免监听器被反复摘挂
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.currentTrack]);

  // 全局快捷键：空格播放/暂停 · ←/→ 快进退 ±5s · ↑/↓ 音量 ±5% · L 歌词舞台 · F 收藏当前曲 · Esc 关闭浮层
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      // 焦点落在控件上时，Space 与方向键属于控件自己的语义：
      //   按钮的 Space 是「激活」，role=slider 的方向键是「微调」。
      // 全局快捷键此前把它们一并吞掉 —— 键盘用户按 Space 激活不了任何按钮，
      // 在进度条上按 → 还会被全局再 seek 一次（+10s 而不是 +5s）。
      const inControl = !!el?.closest('button, a[href], [role="button"], [role="slider"], [contenteditable="true"]');
      if (inControl && (e.code === "Space" || e.key.startsWith("Arrow"))) return;
      if (e.code === "Space") {
        e.preventDefault();
        player.toggle();
        return;
      }
      if (e.key === "Escape") {
        setStageOpen(false);
        setQueueOpen(false);
        return;
      }
      if (!player.currentTrack) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        player.seek(Math.max(0, player.currentTime - 5));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        player.seek(Math.min(player.duration || player.currentTime + 5, player.currentTime + 5));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        player.changeVolume(Math.min(1, Math.round((player.volume + 0.05) * 100) / 100));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        player.changeVolume(Math.max(0, Math.round((player.volume - 0.05) * 100) / 100));
      } else if (e.key === "l" || e.key === "L") {
        setStageOpen((v) => !v);
      } else if (e.key === "f" || e.key === "F") {
        const raw = player.currentRaw.current;
        if (raw) void library.toggleFavorite(raw);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [player, player.currentTime, player.duration, player.volume, library]);

  // 系统媒体控件（锁屏 / 通知栏 / 桌面媒体面板）
  // 开启「锁屏歌词」后，把当前歌词同步到系统媒体控件的副标题，
  // 这样切到后台、锁屏时也能看到正在唱的那一句。
  const mediaLyricEnabled = appSettings.floating.mediaLyric;
  /** 媒体通知里展示的歌词行数：1 = 仅当前句；2 = 当前句 + 下一句预告 */
  const mediaLyricLines = appSettings.floating.mediaLyricLines ?? 2;
  const currentLyricLine = (() => {
    if (!mediaLyricEnabled) return "";
    const ls = player.lyrics;
    if (!ls.length) return "";
    let idx = -1;
    for (let i = 0; i < ls.length; i++) {
      if (player.currentTime >= ls[i].time) idx = i;
      else break;
    }
    return idx >= 0 ? (ls[idx]?.text ?? "") : "";
  })();
  /** 首页迷你播放条始终展示当前句，不受锁屏歌词开关影响。 */
  const miniPlayerLyric = (() => {
    const ls = player.lyrics;
    if (!ls.length) return "";
    let idx = -1;
    for (let i = 0; i < ls.length; i++) {
      if (player.currentTime >= ls[i].time) idx = i;
      else break;
    }
    return idx >= 0 ? (ls[idx]?.text ?? "") : "";
  })();
  /** 下一句歌词：手机通知栏 / 锁屏只有有限文本位，用它做「预告」提升体验 */
  const nextLyricLine = (() => {
    if (!mediaLyricEnabled || mediaLyricLines < 2) return "";
    const ls = player.lyrics;
    if (!ls.length) return "";
    let idx = -1;
    for (let i = 0; i < ls.length; i++) {
      if (player.currentTime >= ls[i].time) idx = i;
      else break;
    }
    const next = ls[idx + 1]?.text ?? "";
    // 与当前句相同时不重复展示
    return next && next !== (idx >= 0 ? ls[idx]?.text : "") ? next : "";
  })();

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const t = player.currentTrack;
    if (t) {
      ms.metadata = new MediaMetadata({
        title: t.name,
        // 锁屏歌词占用副标题位（系统媒体控件只提供标题/副标题/专辑三级文本）。
        // 两行模式用换行在通知栏里扩成两行，把「懂下一句」的信息量也带上。
        artist:
          mediaLyricLines >= 2 && nextLyricLine
            ? `${currentLyricLine || t.artist}\n${nextLyricLine}`
            : currentLyricLine || t.artist,
        album: currentLyricLine ? `${t.artist} · ${t.album}` : t.album,
        artwork: t.picUrl
          ? [{ src: t.picUrl, sizes: "300x300", type: "image/jpeg" }]
          : [{ src: "/icon.svg", sizes: "512x512", type: "image/svg+xml" }],
      });
    }
    ms.playbackState = player.isPlaying ? "playing" : "paused";
    if (t && player.duration > 0 && typeof ms.setPositionState === "function") {
      // 锁屏进度条（部分系统还允许拖动）。参数越界会抛异常，失败只影响进度条
      try {
        ms.setPositionState({
          duration: player.duration,
          position: Math.min(player.currentTime, player.duration),
          playbackRate: player.playbackRate,
        });
      } catch {
        /* 忽略 */
      }
    }
    const safe = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* 浏览器不支持该 action */
      }
    };
    safe("play", () => player.toggle());
    safe("pause", () => player.toggle());
    safe("previoustrack", () => player.step(-1));
    safe("nexttrack", () => player.step(1));
    safe("seekto", (d) => typeof d.seekTime === "number" && player.seek(d.seekTime));
    // 耳机线控 / 通知栏上的快退快进（±10s）
    safe("seekbackward", (d) => player.seek(Math.max(0, player.currentTime - (d.seekOffset ?? 10))));
    safe("seekforward", (d) =>
      player.seek(Math.min(player.duration, player.currentTime + (d.seekOffset ?? 10)))
    );
    return () => {
      (
        [
          "play",
          "pause",
          "previoustrack",
          "nexttrack",
          "seekto",
          "seekbackward",
          "seekforward",
        ] as MediaSessionAction[]
      ).forEach((a) => safe(a, null));
    };
    // currentLyricLine 变化时刷新媒体控件文本，实现逐句锁屏歌词
  }, [player, currentLyricLine, nextLyricLine, mediaLyricLines, mediaLyricEnabled]);

  /* ======================= 渲染 ======================= */
  // 播放状态与媒体歌词同步到 ref：
  // usePlayer 的 deps 回调（isPlaybackStalled / getMediaLyric）需要同步读到最新值
  useEffect(() => {
    playingRef.current = player.isPlaying;
    mediaLyricRef.current = {
      current: currentLyricLine,
      next: nextLyricLine,
      lines: mediaLyricLines,
    };
  }, [player.isPlaying, currentLyricLine, nextLyricLine, mediaLyricLines]);

  /**
   * 安卓壳启动地址自动纠正
   * ------------------------------------------------------------------
   * APK 里 WebView 加载的地址是打包时写死的；一旦服务器换 IP 或隧道换域名就会白屏。
   * 这里在启动时比对一次「用户确认过的地址」，不一致且新地址活着就自动跳过去。
   * 浏览器环境下这是个空操作。
   */
  useServerUrlSelfHeal();

  /**
   * 原生后台保活桥（仅 APK 生效）
   * ------------------------------------------------------------------
   * 浏览器 / PWA 里这个 Hook 完全不做事（Capacitor 不存在，动态 import 直接返回 null）。
   * 在 APK 里它把「正在播什么、播没播」同步给原生前台服务，
   * 让那条常驻通知带上正确的歌名 / 歌词 / 封面，从而做到：
   * 切应用、返回桌面、锁屏都不断播。
   */
  useNativeBackground(
    {
      title: player.currentTrack?.name ?? "",
      // 锁屏副标题优先放歌词（与 mediaSession 的展示口径保持一致）
      subtitle:
        mediaLyricLines >= 2 && nextLyricLine
          ? `${currentLyricLine || player.currentTrack?.artist || ""}\n${nextLyricLine}`
          : currentLyricLine || player.currentTrack?.artist || "",
      artwork: player.currentTrack?.picUrl ?? "",
      playing: player.isPlaying,
      /* 通知栏红心按钮的空/实心：真值在 library.favKeys（网页收藏表）
         切歌时必须显式给值（哪怕是 false），否则上一首的红心会残留成下一首的 */
      liked: isCurrentFav,
      // 锁屏进度条需要：秒 -> 毫秒
      position: Math.max(0, Math.round(player.currentTime * 1000)),
      // 通知栏/锁屏进度条的总刻度。缺了它系统只画一个没有刻度的条，
      // 显示不出「02:13 / 04:20」，也无法拖动进度。
      duration: Math.max(0, Math.round((player.duration || 0) * 1000)),
    },
    appSettings.floating.mobileKeepAlive ?? true
  )
  /**
   * 画中画（PiP）原生能力（仅 Android APK）。
   * ------------------------------------------------------------------
   * 按钮渲染与进入动作都收口在 Hook 里：按钮只在「原生 + 系统支持 +
   * 播放中」时出现；进入后原生生命周期事件（onPictureInPictureModeChanged）
   * 会经 mediaCommand 桥推回 pip:on / pip:off，驱动按钮态实时同步。
   */
  const pip = useNativePiP({
    isNative: isNativeApp,
    platform: nativePlatform,
    apiLevel: 0,
    playing: player.isPlaying,
    title: player.currentTrack?.name ?? "",
    subtitle:
      mediaLyricLines >= 2 && nextLyricLine
        ? `${currentLyricLine || player.currentTrack?.artist || ""}\n${nextLyricLine}`
        : currentLyricLine || player.currentTrack?.artist || "",
    artwork: player.currentTrack?.picUrl ?? "",
  });
;

  /**
   * 锁屏 / 通知栏 / 耳机按键 -> 网页播放控制（仅 APK 生效）
   * ------------------------------------------------------------------
   * WebView 不会把 navigator.mediaSession 桥接到系统，所以锁屏上的按钮
   * 实际由原生 MediaSession 捕获，再通过插件推给这里。
   *
   * ★ 职责划分（2026-11-05 真机事故后明确）★
   *   · **原生管音频真的动**：通知栏 / 锁屏的按键由原生直接控制 ExoPlayer。
   *     必须原生直控 —— App 在后台时 WebView 的 JS 被系统冻结，
   *     只靠网页执行的话，按了暂停音乐照放。
   *   · **网页管界面跟着变**：收到命令后只同步自己的播放状态，
   *     **不再操作音频**。否则原生已暂停、网页又 toggle 一次，
   *     两边对着干，状态错乱。
   *
   * 决策逻辑抽在 lib/mediaCommand.ts，由单元测试钉死。
   */
  useNativeMediaCommands((command) => {
    // 进度调整：形如 "seek:12345"（毫秒）
    if (command.startsWith("seek:")) {
      const ms = Number(command.slice(5));
      if (Number.isFinite(ms) && ms >= 0) player.seek(ms / 1000);
      return;
    }
    /**
     * 悬浮窗设置面板 → 网页的写回（"overlaySet:alpha=55,color=cyan"）。
     * 用户在桌面小窗上拖了透明度/选了颜色/按了 A±，这里落进设置（单一事实源），
     * 随后 useNativeOverlayLyric 的推送把同一个值送回原生 —— 两端从此不打架，
     * 且 App 设置页的滑块/色板高亮实时跟着小窗走。相同值不产生新推送（幂等）。
     * 解析/钳位在 lib/overlayWriteback（与原生钳位同宽的约定由单元测试钉住）。
     */
    if (command.startsWith(OVERLAY_SET_PREFIX)) {
      const floating = applyOverlayWriteback(appSettings.floating, command);
      if (floating) saveSettings({ floating });
      return;
    }
    switch (resolveMediaCommandAction(command)) {
      case "sync-playing":
      case "sync-paused":
        // 音频已由原生操作，这里只把界面状态对齐原生
        void player.syncNativePlayingState();
        break;
      case "next":
        player.step(1);
        break;
      case "previous":
        player.step(-1);
        break;
      default:
        break;
    }
    switch (command) {
      /**
       * 通知栏红心（收藏）—— 复刻网易云通知栏最左那颗红心。
       * 原生只负责说"用户点了一下"，落库、切换、刷新列表全在网页侧，
       * 单一事实来源才不会出现"通知栏显示已收藏、我的收藏里却没有"。
       */
      case "like": {
        const raw = player.currentRaw.current;
        if (raw) void library.toggleFavorite(raw);
        break;
      }
      /**
       * 通知栏「桌面歌词」按钮。
       * 原生会**同时**本地切换悬浮窗（保证锁屏/后台也立刻有反应），
       * 但网页这里必须照样翻转设置 —— 否则网页仍认为小窗是关的，
       * 下一次渲染就会执行 overlay({ on:false }) 把用户刚开的小窗关掉
       * （这正是"桌面歌词无法自由开/关"的根因）。
       * 翻转后 useNativeOverlayLyric 会把歌词连同新状态一起推过去，两边收敛。
       */
      case "lyric": {
        const next = !(appSettings.floating.overlayLyric ?? false);
        saveSettings({ floating: { ...appSettings.floating, overlayLyric: next } });
        break;
      }
      default:
        break;
    }
  }, appSettings.floating.mobileKeepAlive ?? true);

  /**
   * 跨应用悬浮歌词（仅安卓 App，用户开启「跨应用歌词」且已授予悬浮窗权限时）
   * ------------------------------------------------------------------
   * 原生悬浮窗只显示纯文本两行；配色从网页的悬浮配色表里翻译成
   * "#RRGGBB" 传过去（配色表只有这一份事实来源，原生不再复制一套）。
   * 没有歌词的行（纯音乐等）传歌名兜底，保证小窗永远有内容。
   */
  /**
   * 桌面歌词逐字扫色（卡拉OK）数据：当前行 chars 时间轴的紧凑编码。
   * 编码 = 每字 "起,止"（曲目毫秒）逗号串接；只在换行时随歌词推一次，
   * 原生拿锚点自走时钟 —— 逐字高亮零额外 IPC（对标网易云桌面歌词扫色）。
   */
  /**
   * 逐字扫色的锚点取值器。
   *
   * 必须是**稳定的函数引用**，且调用时才读播放位置：
   *
   * 真机复盘：原先写成内联箭头函数 `() => ({ audioMs: player.currentTime * 1000, ... })`，
   * 每次渲染都会生成新闭包。hook 侧用一个 useEffect 把它存进 ref，
   * 而下发歌词的 effect 与之在同一次 commit 里按声明顺序执行 ——
   * 一旦顺序不利，取到的就是首帧那个 currentTime 还是 0 的旧闭包。
   * 症状很隐蔽：时间轴、锚点字段、IPC 全部正常，只有扫色一个字都不亮
   * （日志里 23 次推送 anchorMs 全为 0）。
   *
   * 现在把「播放位置」放进 ref，取值器本身用 useCallback 固定引用，
   * 于是无论 effect 以什么顺序执行、闭包是哪个版本，读到的都是最新值。
   */
  const playerClockRef = useRef({ t: 0, rate: 1 });
  useEffect(() => {
    playerClockRef.current.t = player.currentTime || 0;
    playerClockRef.current.rate = player.playbackRate || 1;
  });
  const overlayAnchor = useCallback(() => {
    const { t, rate } = playerClockRef.current;
    return { audioMs: Math.round(t * 1000), at: Date.now(), rate };
  }, []);

  const overlayKaraoke = (() => {
    /* 条件必须与 currentLyricLine 对齐（它同样要求 mediaLyricEnabled），
     * 否则二者的行索引会不一致：关闭媒体歌词时 line 退回歌名兜底，
     * 却仍把歌词的逐字时间轴推给原生，原生就会拿歌词时间轴去扫歌名的字。 */
    if (!overlayLyricOn || !mediaLyricEnabled || !(appSettings.floating.wordFlow ?? true)) return "";
    const ls = player.lyrics;
    if (!ls.length) return "";
    let idx = -1;
    for (let i = 0; i < ls.length; i++) {
      if (player.currentTime >= ls[i].time) idx = i;
      else break;
    }
    const chars = idx >= 0 ? ls[idx].chars : undefined;
    if (!chars || chars.length < 2) return ""; // 无逐字时间轴：整行高亮兜底
    return chars.map((c) => `${Math.round(c.start * 1000)},${Math.round(c.end * 1000)}`).join(",");
  })();

  useNativeOverlayLyric(
    {
      /* 复用与页面浮层互斥后的判定，保证两条通道口径一致 */
      enabled: overlayLyricOn,
      line: currentLyricLine || player.currentTrack?.name || "Music Holo",
      next: nextLyricLine,
      color:
        FLOATING_COLOR_STYLES[appSettings.floating.color ?? "cyan"]?.solid ?? "#38ef7d",
      sizeSp: appSettings.floating.fontSize ?? 16,
      dual: (appSettings.floating.mediaLyricLines ?? 2) >= 2,
      /* 桌面小窗个性化：不透明度 / 背景底衬 / 位置锁定 */
      alpha: appSettings.floating.overlayAlpha ?? 100,
      bg: appSettings.floating.overlayBg ?? 0,
      lock: appSettings.floating.overlayLock ?? false,
      /* 小窗播放控制：按钮行开不开、播放暂停键显示哪个图标（跟着真实播放状态） */
      controls: appSettings.floating.overlayControls ?? false,
      playing: player.isPlaying,
      /* 逐字扫色：资源篮 + 锚点取值器（hook 在 IPC 发送那一刻采样） */
      karaoke: overlayKaraoke,
      karaokeAnchor: overlayAnchor,
    },
    () => {
      if (window.confirm("跨应用悬浮歌词需要「显示在其他应用上层」权限。\n现在去系统设置里打开吗？（Music Holo → 允许悬浮窗）")) {
        void requestNativeOverlayPermission();
      }
    }
  );

  return (
    <div
      /* 底部留白 = 播放条(约 68px) + 移动端导航(56px + 安全区)：最后一行内容永不被浮层遮住 */
      className="holo-page-shell min-h-screen text-[var(--holo-text-strong)] transition-colors duration-500 pb-[calc(7.6rem+env(safe-area-inset-bottom))] sm:pb-28"
      /* 主题只通过 data-holo-theme 交给 CSS 变量处理。
         这里**不能**再写内联 --holo-red：内联声明会遮蔽
         :root[data-holo-scheme="dark"] 里的提亮色，导致深色下主题色
         在深底上只有 2.9:1 的对比度（实测缺陷）。 */
      data-holo-theme={visualTheme}
    >
      <PullRefreshIndicator pull={pullDistance} refreshing={pullRefreshing} />
      <NeteaseHeader
        view={catalog.view}
        onViewChange={navSelect}
        keyword={catalog.keyword}
        onKeywordChange={catalog.setKeyword}
        onSearch={() => void catalog.search(catalog.keyword)}
        onOpenScript={() => setHubOpen(true)}
        onOpenBench={() => setBenchOpen(true)}
        hasTrack={!!player.currentTrack}
        platformName={
          catalog.view === "search" && catalog.searchScope === "all" ? "全平台" : pMeta.name
        }
        themePrimary={activeTheme.primary}
        themeSecondary={activeTheme.secondary}
        subNav={subNav}
        subNavActiveId={
          catalog.view === "library"
            ? catalog.activeChartId
              ? `chart:${catalog.activeChartId}`
              : undefined
            : activeSub
        }
        onSubNav={handleSubNav}
        platform={catalog.view === "discover" || catalog.view === "library" ? catalog.platform : undefined}
        onSelectPlatform={catalog.changePlatform}
        sourceSupports={sourceSupports}
        user={authUser}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
      >
        {catalog.view === "search" && (
          <PlatformTabs
            isSearchView
            platform={catalog.platform}
            searchScope={catalog.searchScope}
            searchCounts={catalog.searchCounts}
            sourceSupports={sourceSupports}
            onSelectPlatform={catalog.changePlatform}
            onSelectScope={catalog.changeSearchScope}
          />
        )}
      </NeteaseHeader>

      {/* 云同步状态徽标（P0 第 3 步）：四态展示 + 失败/离线重试 */}
      <SyncStatusBadge />

      <main className="relative z-10 mx-auto mt-3 w-full max-w-[1240px] px-2.5 pb-10 sm:mt-6 sm:px-5">
        {/* 主内容区（左右侧栏已删除：导航在顶栏，工具在播放器/设置中心）
            以当前视图为 key：切换视图即重新挂载，配合 view-enter 过渡
            制造「翻页连续感」；方向由浏览深度决定（见 VIEW_DEPTH）。 */}
        <section
          key={catalog.view}
          className={`mx-auto min-w-0 max-w-[1180px] space-y-5 ${
            viewDir === "back" ? "holo-view-enter-back" : "holo-view-enter"
          }`}
        >
          {openPlaylistId !== null ? (
            <PlaylistDetail
              playlistId={openPlaylistId}
              onBack={() => setOpenPlaylistId(null)}
              onPlay={(t, list) => {
                player.setQueue(list);
                void player.play(t, { addToQueue: false });
              }}
              onAddToQueue={addToQueue}
            />
          ) : (
          <>
          {catalog.view === "artist" && catalog.artist && (
            <ArtistHeader
              artist={catalog.artist}
              onPlayAll={playAll}
              onClose={() => switchView("discover")}
              activeAlbumId={catalog.artistTab.albumId}
              onSelectAlbum={(id) => {
                if (id === null) catalog.backFromAlbum();
                else void catalog.openAlbum(id);
              }}
            />
          )}

          {/* ◎ 歌手页：热门歌曲表紧跟歌手头图（对标网易云歌手主页布局） */}
          {catalog.view === "artist" && trackTableBlock}

          {/* ◎ 音乐库：主-次双栏（主：榜单切换器+曲目表；次：风格频道+歌手专区） */}
          {catalog.view === "library" && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
              <div className="min-w-0 space-y-5">
                {catalog.charts.length > 0 && (
                  <div id="charts-section" className="scroll-mt-24">
                    <ChartTabs
                      charts={catalog.charts}
                      activeId={catalog.activeChartId}
                      onSelect={catalog.selectChart}
                      accent={pMeta.cssColor}
                    />
                  </div>
                )}
                {/* 榜单曲目表紧跟切换器（内容前置，无需拉到底部） */}
                {trackTableBlock}
              </div>

              {/* ◎ 右侧次级栏：风格频道 + 歌手专区并排展示，随页面自然滚动 */}
              <aside className="min-w-0 space-y-4">
                <div id="style-channels-section" className="scroll-mt-24">
                  <StyleChannels
                    compact
                    onSelectStyle={(tag: StyleTag) => {
                      notify("info", `已进入【${tag.name}】风格频道`);
                      void catalog.search(tag.query, "all");
                    }}
                  />
                </div>
                <div id="artists-section" className="scroll-mt-24">
                  <Surface className="overflow-hidden rounded-2xl">
                    <div className="flex items-center gap-2 border-b border-[var(--holo-border)] px-3.5 py-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-600">
                        <Users className="h-3.5 w-3.5" />
                      </span>
                      <h3 className="text-xs font-bold text-[var(--holo-text-strong)]">歌手专区</h3>
                      <span className="ml-auto text-[9px] text-[var(--holo-text-subtle)]">榜单热点歌手</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 p-2.5 sm:grid-cols-4 lg:grid-cols-3">
                      {artistStats.map(([name, count]) => (
                        <button
                          key={name}
                          onClick={() => void catalog.openArtist(name)}
                          className="group flex flex-col items-center gap-1 rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] p-2 transition hover:-translate-y-0.5 hover:border-[var(--holo-red)]/40 hover:shadow-md"
                        >
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#ffb199] to-[var(--holo-red)] text-sm font-black text-white shadow-sm transition group-hover:scale-105">
                            {name.slice(0, 1)}
                          </span>
                          <span className="w-full truncate text-center text-[9px] font-semibold text-[var(--holo-text-strong)] group-hover:text-[var(--holo-red)]">
                            {name}
                          </span>
                          <span className="text-[8px] text-[var(--holo-text-subtle)]">{count} 首在榜</span>
                        </button>
                      ))}
                    </div>
                  </Surface>
                </div>
              </aside>
            </div>
          )}

          {!isOnline && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200/70 bg-rose-50/70 px-3 py-1.5 text-[11px] text-[#7a3b47] dark:border-rose-400/25 dark:bg-rose-500/12 dark:text-rose-200">
              <span>
                <b className="font-semibold">当前离线</b>
                ：正在展示本机缓存的内容；联网后榜单与搜索会自动恢复刷新
              </span>
              <button
                type="button"
                onClick={() => {
                  if (catalog.view === "search") void catalog.search(catalog.submittedKeyword, catalog.searchScope);
                  else void catalog.loadCharts(catalog.platform);
                }}
                className="shrink-0 rounded-full border border-rose-300/70 px-2 py-0.5 text-[10px] font-bold text-rose-800 transition hover:bg-rose-100"
              >
                重试
              </button>
            </div>
          )}

          {catalog.error && (
            <Alert tone={catalog.error.tone === "danger" ? "danger" : "warning"} title={catalog.error.title}>
              {catalog.error.detail}
            </Alert>
          )}

          {catalog.view === "search" && catalog.cachedPlatforms.length > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-200/60 bg-sky-50/60 px-3 py-1.5 text-[11px] text-[#3d5a78] dark:border-sky-400/25 dark:bg-sky-500/12 dark:text-sky-200">
              <span>
                <b className="font-semibold">部分结果来自本机缓存</b>
                ：{catalog.cachedPlatforms.map((id) => PLATFORM_MAP[id as PlatformId]?.short ?? id).join("、")}
                {/* 命中新鲜缓存时网络可能是好的（后台正在刷新），
                    不能一律说「网络暂不可用」——那会让用户误判自己的网络 */}
                {isOnline ? "（已命中缓存，正在后台刷新）" : "（网络暂不可用，联网后自动刷新）"}
              </span>
              <button
                type="button"
                onClick={() => void catalog.search(catalog.submittedKeyword, catalog.searchScope)}
                className="shrink-0 rounded-full border border-sky-300/60 px-2 py-0.5 text-[10px] font-bold text-sky-800 transition hover:bg-sky-100"
              >
                重新搜索
              </button>
            </div>
          )}

          {catalog.view === "search" && unavailableSearch.length > 0 && (
            <div className="rounded-xl border border-amber-200/60 bg-amber-50/50 px-3 py-1.5 text-[11px] text-[#765d33] dark:border-amber-400/25 dark:bg-amber-500/12 dark:text-amber-200">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-amber-800">
                  {unavailableSearch.length} 个平台未返回结果（如实展示原生结果）
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void catalog.search(catalog.submittedKeyword, catalog.searchScope)}
                    className="rounded-full border border-amber-300/70 px-2 py-0.5 text-[10px] font-bold text-amber-900 transition hover:bg-amber-100"
                  >
                    重试
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowUnavailableDetails((v) => !v)}
                    className="flex items-center gap-1 text-[10.5px] font-medium text-amber-900/70 hover:text-amber-900"
                  >
                    <span>{showUnavailableDetails ? "收起原因" : "展开原因"}</span>
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${showUnavailableDetails ? "rotate-180" : ""}`} />
                  </button>
                </div>
              </div>
              {showUnavailableDetails && (
                <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1 border-t border-amber-200/40 pt-1.5 animate-fade-in">
                  {unavailableSearch.map(([id, msg]) => (
                    <span key={id} className="text-[#6b5837] dark:text-amber-200">
                      <b className="font-medium text-[var(--holo-text-strong)]">{PLATFORM_MAP[id as PlatformId]?.short}</b>: {msg}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ◎ 搜索结果表紧跟页签行（对标网易云搜索结果页，结果即主角） */}
          {catalog.view === "search" && trackTableBlock}

          {catalog.view === "discover" &&
            (activeSub === "playlists-entry" ? (
              openPublicPlaylist ? (
                <PublicPlaylistDetail
                  playlistId={openPublicPlaylist.id}
                  initialInfo={openPublicPlaylist}
                  onBack={() => setOpenPublicPlaylist(null)}
                  onPlayAll={(tracks) => {
                    player.setQueue(tracks);
                    if (tracks.length > 0) void player.play(tracks[0], { addToQueue: false });
                  }}
                  onPlayTrack={(track) => {
                    void player.play(track, { addToQueue: true });
                  }}
                  onToggleFav={(t) => void library.toggleFavorite(t)}
                  favKeys={library.favKeys}
                  currentKey={currentKey}
                  isPlaying={player.isPlaying}
                  onImport={async (plId) => {
                    try {
                      const res = await appFetch("/api/music/playlist-import", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ playlistId: plId }),
                      });
                      const j = await res.json();
                      if (j.success) {
                        notify("ok", `已将《${j.data?.name ?? "歌单"}》(${j.data?.imported ?? 0}首) 保存至我的歌单`);
                        void library.loadPlaylists();
                      } else if (res.status === 401 || j.code === "AUTH_REQUIRED") {
                        notify("err", "导入歌单需先登录，请点击右上角头像登录后再试");
                      } else {
                        notify("err", j.error || "保存失败");
                      }
                    } catch {
                      notify("err", "网络请求失败");
                    }
                  }}
                />
              ) : (
                <PlaylistSquare
                  onSelectPlaylist={(pl) => {
                    setOpenPublicPlaylist(pl);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  onQuickPlay={async (plId) => {
                    try {
                      const result = await catalogService.playlistDetail(String(plId));
                      const json = result.ok ? { success: true, data: result.data } : { success: false };
                      if (json.success && json.data?.tracks?.length > 0) {
                        player.setQueue(json.data.tracks);
                        void player.play(json.data.tracks[0], { addToQueue: false });
                        notify("ok", `开始播放歌单《${json.data.name}》`);
                      }
                    } catch {
                      notify("err", "播放歌单失败");
                    }
                  }}
                />
              )
            ) : activeSub === "artists-entry" ? (
              <ArtistSquare
                onSelectArtist={(name) => {
                  void catalog.openArtist(name);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
            ) : activeSub === "style-entry" ? (
              openPublicPlaylist ? (
                <PublicPlaylistDetail
                  playlistId={openPublicPlaylist.id}
                  initialInfo={openPublicPlaylist}
                  onBack={() => setOpenPublicPlaylist(null)}
                  onPlayAll={(tracks) => {
                    player.setQueue(tracks);
                    if (tracks.length > 0) void player.play(tracks[0], { addToQueue: false });
                  }}
                  onPlayTrack={(track) => {
                    void player.play(track, { addToQueue: true });
                  }}
                  onToggleFav={(t) => void library.toggleFavorite(t)}
                  favKeys={library.favKeys}
                  currentKey={currentKey}
                  isPlaying={player.isPlaying}
                  onImport={async (plId) => {
                    try {
                      const res = await appFetch("/api/music/playlist-import", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ playlistId: plId }),
                      });
                      const j = await res.json();
                      if (j.success) {
                        notify("ok", `已将《${j.data?.name ?? "歌单"}》(${j.data?.imported ?? 0}首) 保存至我的歌单`);
                        void library.loadPlaylists();
                      } else if (res.status === 401 || j.code === "AUTH_REQUIRED") {
                        notify("err", "导入歌单需先登录，请点击右上角头像登录后再试");
                      } else {
                        notify("err", j.error || "保存失败");
                      }
                    } catch {
                      notify("err", "网络请求失败");
                    }
                  }}
                />
              ) : (
                <StyleSquare
                  onSelectPlaylist={(pl) => {
                    setOpenPublicPlaylist(pl);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  onQuickPlay={async (plId) => {
                    try {
                      const result = await catalogService.playlistDetail(String(plId));
                      const json = result.ok ? { success: true, data: result.data } : { success: false };
                      if (json.success && json.data?.tracks?.length > 0) {
                        player.setQueue(json.data.tracks);
                        void player.play(json.data.tracks[0], { addToQueue: false });
                        notify("ok", `开始播放歌单《${json.data.name}》`);
                      }
                    } catch {
                      notify("err", "播放歌单失败");
                    }
                  }}
                />
              )
            ) : (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
              <div className="min-w-0 space-y-5">
              {/* 对标网易云发现页：轮播横幅最顶 */}
              <HoloCarouselBanner
                isPlaying={player.isPlaying}
                onPlayBanner={(kw) => {
                  if (kw) {
                    void catalog.search(kw, "all");
                  } else if (catalog.listTracks.length > 0) {
                    playTrack(catalog.listTracks[0]);
                  }
                }}
                onQuickSearch={(kw) => void catalog.search(kw, "all")}
              />

              <ChannelQuickNav
                isHeartbeatActive={player.playMode === "heartbeat"}
                onSelect={(id: QuickEntryId) => {
                  if (id === "daily") {
                    if (catalog.listTracks.length > 0) playTrack(catalog.listTracks[0]);
                    return;
                  }
                  if (id === "heartbeat") {
                    startHeartbeat();
                    return;
                  }
                  // 资源域入口：一站式直达（榜单/风格/歌手 → 音乐库锚点；歌单 → 个人中心）
                  goToResource(id);
                }}
              />

              {catalog.listTracks.length >= 4 && (
                <PersonalizedRecs
                  catalog={catalog.listTracks}
                  history={library.history}
                  favorites={library.favorites}
                  isPlaying={player.isPlaying}
                  onPlay={(t) => playTrack(t)}
                  onOpenArtist={(n) => void catalog.openArtist(n)}
                />
              )}

              {/* ◎ 热门曲目表前置到首屏（对标网易云推荐页内容前置原则，免滚动直达） */}
              {trackTableBlock}
              </div>

              {/* ◎ 右侧次级栏（lg+）：次要资源并排展示，随页面自然滚动 */}
              <aside className="min-w-0 space-y-4">
                {/* 每日博客：右栏顶部次级展示（按日轮换） */}
                <DailyBlogCard
                  compact
                  onPlayRecommend={(query) => {
                    notify("info", `已为你生成【${query}】雷达歌单`);
                    void catalog.search(query, "all");
                  }}
                />
                <StyleGuess
                  compact
                  styles={STYLE_CHANNELS}
                  topArtistLabel={topArtistName}
                  onSelectStyle={(tag) => {
                    notify("info", `为你播放【${tag.name}】风格精选`);
                    void catalog.search(tag.query, "all");
                  }}
                />
                <RecommendedPlaylistRail
                  compact
                  charts={catalog.charts}
                  nickname={nickname}
                  onOpenChart={(chartId) => {
                    switchView("library");
                    catalog.selectChart(chartId);
                    window.setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 120);
                  }}
                  favChartIds={library.favPlaylistIds}
                  onToggleFavChart={(chart) =>
                    void library.toggleFavoritePlaylist({
                      sourceId: chart.id,
                      name: chart.name,
                      cover: chart.cover ?? null,
                      updateFreq: chart.updateFrequency ?? null,
                    })
                  }
                />
                {/* 雷达漫游：窄栏小卡列表（原主栏模块移植） */}
                <RadarAndRoaming
                  compact
                  showDailyLog={false}
                  nickname={nickname}
                  isPlaying={player.isPlaying}
                  onPlayRadar={(query) => {
                    notify("info", `已为你生成【${query}】雷达歌单`);
                    void catalog.search(query, "all");
                  }}
                  onPlayRoaming={() => {
                    const pool = library.favorites.length > 0 ? library.favorites : catalog.listTracks;
                    if (pool.length > 0) {
                      const randomPick = pool[Math.floor(Math.random() * pool.length)];
                      playTrack(randomPick);
                      notify("ok", `已开启时光漫游：${randomPick.name}`);
                    }
                  }}
                />
                {/* 相似歌曲 + 相似艺人：本地信号实时计算（原主栏模块移植） */}
                <SimilarDiscover
                  compact
                  seed={similarSeed}
                  pool={similarPool}
                  isPlaying={player.isPlaying}
                  currentKey={currentKey}
                  onPlay={(t, list) => {
                    player.setQueue(list);
                    playTrack(t, false);
                  }}
                  onArtistClick={(name) => void catalog.openArtist(name)}
                />
                {/* 最近播放：真实历史数据，点击即续播（右栏填充，免滚动直达） */}
                <Surface className="overflow-hidden rounded-2xl">
                  <div className="flex items-center gap-2 border-b border-[var(--holo-border)] px-3.5 py-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-600">
                      <History className="h-3.5 w-3.5" />
                    </span>
                    <h3 className="text-xs font-bold text-[var(--holo-text-strong)]">最近播放</h3>
                    <button onClick={() => switchView("history")} className="ml-auto text-[9px] text-[var(--holo-text-subtle)] transition hover:text-[var(--holo-red)]">
                      全部 ›
                    </button>
                  </div>
                  {library.history.length > 0 ? (
                    <div className="space-y-0.5 p-2">
                      {library.history.slice(0, 5).map((t) => (
                        <button
                          key={`${t.platformId}:${t.id}`}
                          onClick={() => playTrack(t)}
                          className="group flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left transition hover:bg-[var(--holo-surface-hover)]"
                        >
                          <span className="relative block h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-[#e8eaf2] to-[#d5d8e6]">
                            {t.picUrl ? (
                              <HoloImage src={t.picUrl} alt={t.name} sizes="36px" className="transition duration-500 group-hover:scale-110" />
                            ) : (
                              <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#3d4160] to-[#7b67ad] text-white/80">
                                <Disc3 className="h-4 w-4" />
                              </span>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[11px] font-semibold text-[var(--holo-text-strong)] transition group-hover:text-[var(--holo-red)]">{t.name}</span>
                            <span className="block truncate text-[9px] text-[var(--holo-text-muted)]">{t.artists.map((a) => a.name).join(" / ")}</span>
                          </span>
                          <Play className="h-3 w-3 shrink-0 fill-current text-[var(--holo-text-subtle)] transition group-hover:text-[var(--holo-red)]" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="px-3.5 py-4 text-center text-[10px] leading-relaxed text-[var(--holo-text-muted)]">还没有播放记录，从上方热榜挑一首开始吧</p>
                  )}
                </Surface>
                {/* 热门歌手：当前热榜真实歌手统计，点击进入歌手页 */}
                {artistStats.length > 0 && (
                  <Surface className="overflow-hidden rounded-2xl">
                    <div className="flex items-center gap-2 border-b border-[var(--holo-border)] px-3.5 py-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-600">
                        <Users className="h-3.5 w-3.5" />
                      </span>
                      <h3 className="text-xs font-bold text-[var(--holo-text-strong)]">热门歌手</h3>
                      <span className="ml-auto text-[9px] text-[var(--holo-text-subtle)]">榜单统计</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 p-2.5">
                      {artistStats.slice(0, 6).map(([name, count]) => (
                        <button
                          key={name}
                          onClick={() => void catalog.openArtist(name)}
                          className="group flex flex-col items-center gap-1 rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] p-2 transition hover:-translate-y-0.5 hover:border-[var(--holo-red)]/40 hover:shadow-md"
                        >
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#ffb199] to-[var(--holo-red)] text-sm font-black text-white shadow-sm transition group-hover:scale-105">
                            {name.slice(0, 1)}
                          </span>
                          <span className="w-full truncate text-center text-[9px] font-semibold text-[var(--holo-text-strong)] group-hover:text-[var(--holo-red)]">{name}</span>
                          <span className="text-[8px] text-[var(--holo-text-subtle)]">{count} 首在榜</span>
                        </button>
                      ))}
                    </div>
                  </Surface>
                )}
              </aside>
            </div>
          ))}

          {/* ◎ 个人中心：页签头（me/favorites/history 同属个人中心域，列表在下方组合区渲染） */}
          {(catalog.view === "me" || catalog.view === "favorites" || catalog.view === "history") && (
            <MeView
              view={catalog.view}
              nickname={nickname}
              avatar={authUser?.avatar}
              onAvatarChange={(newAvatar) => {
                setAuthUser((prev) => (prev ? { ...prev, avatar: newAvatar } : null));
                notify("ok", "个性头像已更新！");
              }}
              favCount={library.favorites.length}
              historyCount={library.history.length}
              playlistCount={playlistCount}
              historyMode={library.historyMode}
              onTab={(tab) => {
                // 「听歌排行」与「最近播放」共用历史视图，但进入时先切到对应统计模式
                if (tab === "ranking") {
                  void library.switchHistoryMode(HISTORY_MODE.top);
                  switchView("history");
                  return;
                }
                if (tab === "history") void library.switchHistoryMode(HISTORY_MODE.recent);
                switchView(tab === "playlists" ? "me" : (tab as ViewKey));
              }}
            />
          )}

          {/* ◎ 设置中心 */}
          {catalog.view === "settings" && (
            <SettingsPage
              key={settingsFocus ? `settings-${settingsFocus.id}-${settingsFocus.nonce}` : "settings"}
              nickname={nickname}
              initialSection={settingsFocus?.id}
              onNicknameChange={(v) => {
                saveSettings({ nickname: v });
                notify("ok", `昵称已更新为「${v}」`);
              }}
              visualTheme={visualTheme}
              onThemeChange={changeTheme}
              colorScheme={colorScheme}
              onColorSchemeChange={changeColorScheme}
              activeTheme={activeTheme}
              floatingLyric={floatingLyric}
              onToggleFloatingLyric={() => {
                const next = !floatingLyric;
                saveSettings({ floatingLyric: next });
                notify("info", next ? "桌面悬浮歌词已开启" : "桌面悬浮歌词已关闭");
              }}
              quality={player.quality}
              onQuality={(q) => player.changeQuality(q)}
              playMode={player.playMode}
              onPlayMode={(m) => player.setPlayMode(m)}
              volume={player.volume}
              onVolume={player.changeVolume}
              playbackRate={player.playbackRate}
              onPlaybackRate={player.changePlaybackRate}
              sleepMinutes={sleepMinutes}
              onSleepMinutes={(m) => {
                setSleepMinutes(m);
                notify("info", m > 0 ? `已设置 ${m} 分钟后自动停止播放` : "已取消睡眠定时");
              }}
              strategy={strategy}
              onStrategyChange={changeStrategy}
              publicFallback={publicFallback}
              onPublicFallback={changePublicFallback}
              autoQuality={appSettings.autoQuality !== false}
              onAutoQuality={(v) => {
                saveSettings({ autoQuality: v });
                // 开启时立刻按当前网络决策一次，用户不用等网络事件
                if (v) {
                  const net = readNetworkState();
                  const d = decideQuality({
                    kind: net.kind,
                    generation: net.generation,
                    saveData: net.saveData,
                  });
                  if (d.quality !== player.quality) player.changeQualityAuto(d.quality, d.reason);
                  else notify("info", d.reason);
                }
              }}
              onOpenHub={() => setHubOpen(true)}
              onOpenBench={() => setBenchOpen(true)}
              authUser={authUser}
              onOpenAuth={() => setAuthModalOpen(true)}
              onLogout={handleLogout}
              onSetAudioSink={player.setAudioSinkId}
            />
          )}

          {/* ◎ 收藏的榜单歌单：一键收藏后在此直达（真实后端数据） */}
          {catalog.view === "me" && library.favPlaylists.length > 0 && (
            <div className="holo-card overflow-hidden rounded-2xl">
              <div className="flex items-center gap-2 border-b border-[var(--holo-border)] px-4 py-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--holo-red)]/10 text-[var(--holo-red)]">
                  <Heart className="h-4 w-4 fill-current" />
                </span>
                <h3 className="text-sm font-bold text-[var(--holo-text-strong)]">收藏的歌单</h3>
                <span className="text-[10px] text-[var(--holo-text-subtle)]">{library.favPlaylists.length} 个</span>
                {library.favPlaylists.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setFavPlaylistsExpanded((v) => !v)}
                    className="ml-auto flex items-center gap-1 text-[11px] font-medium text-[var(--holo-red)] hover:underline"
                  >
                    <span>{favPlaylistsExpanded ? "收起" : `展开全部 (${library.favPlaylists.length})`}</span>
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${favPlaylistsExpanded ? "rotate-180" : ""}`} />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2.5 p-3 sm:grid-cols-4 lg:grid-cols-6">
                {(favPlaylistsExpanded ? library.favPlaylists : library.favPlaylists.slice(0, 6)).map((fp) => (
                  <div key={fp.id} className="group relative">
                    <button
                      onClick={() => {
                        switchView("library");
                        catalog.selectChart(fp.sourceId);
                        window.setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 120);
                      }}
                      className="block w-full text-left"
                      aria-label={`打开收藏歌单 ${fp.name}`}
                    >
                      <div className="relative aspect-square overflow-hidden rounded-xl bg-gradient-to-br from-[#e8eaf2] to-[#d5d8e6] shadow-sm transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lg">
                        {fp.cover ? (
                          <HoloImage src={fp.cover} alt={fp.name} sizes="(max-width: 640px) 30vw, 150px" className="transition duration-500 group-hover:scale-110" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#3d4160] to-[#7b67ad] text-white/80">
                            <Disc3 className="h-7 w-7" />
                          </span>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
                      </div>
                      <p className="mt-1.5 truncate text-[11px] font-semibold text-[var(--holo-text-strong)] transition group-hover:text-[var(--holo-red)]">{fp.name}</p>
                      <p className="truncate text-[10px] text-[var(--holo-text-muted)]">{fp.updateFreq ?? "实时更新"}</p>
                    </button>
                    <button
                      onClick={() => void library.toggleFavoritePlaylist({ sourceId: fp.sourceId, name: fp.name })}
                      aria-label="取消收藏"
                      title="取消收藏"
                      className="absolute right-1 top-1 rounded-full bg-black/40 p-1 text-white opacity-0 backdrop-blur transition hover:text-[var(--holo-red)] group-hover:opacity-100"
                    >
                      <Heart className="h-3 w-3 fill-current" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ◎ 本地音乐入口：独立路由 /local-music。
              只读设备音频文件，断网可用；权限与扫描分支在那一页内自洽。 */}
          {catalog.view === "me" && (
            <a
              href="/local-music"
              className="holo-card mb-3 flex items-center gap-3 rounded-2xl px-4 py-3.5 transition hover:border-[var(--holo-red)]/40"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--holo-tint-9)] text-[var(--holo-red)]">
                <ListMusic className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-[var(--holo-text-strong)]">本地音乐</span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-[var(--holo-text-muted)]">
                  扫描设备里的音频文件，断网也能播放；需要授予音乐文件访问权限
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--holo-text-subtle)]" />
            </a>
          )}

          {/* ◎ 歌单页签：我的歌单卡片列表（个人中心-歌单页签下、未进入具体歌单时） */}
          {catalog.view === "me" && (
            <PlaylistListPanel
              onOpenPlaylist={(id) => {
                setOpenPlaylistId(id);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              onRefresh={() => void library.loadPlaylists().then(setPlaylistCount)}
            />
          )}

          {/* ◎ 收藏 / 历史：列表紧跟个人中心页签头（页签头在上，无需滚动） */}
          {(catalog.view === "favorites" || catalog.view === "history") && trackTableBlock}

          </>
          )}
         </section>

      </main>

      {/* 返回顶部浮动按钮（滚动超过 600px 出现，位于播放器上方） */}
      <BackToTop />

      {/* 明暗外观：设置变化 + 系统主题变化都从这里落到 <html>。
          首帧由 layout.tsx 里的内联脚本抢先写好，不会闪白。 */}
      <ColorSchemeSync scheme={colorScheme} />

      {/* ======================= 播放器与弹层 ======================= */}
      <PlayerBar
        track={player.currentTrack}
        isPlaying={player.isPlaying}
        isResolving={player.isResolving}
        recoveryState={player.recoveryState}
        error={player.failure?.title ?? player.lastFailure?.title ?? null}
        sourceName={player.resolved?.sourceName || sourceName}
        currentTime={player.currentTime}
        currentLyric={miniPlayerLyric}
        duration={player.duration}
        volume={player.volume}
        playbackRate={player.playbackRate}
        playMode={player.playMode}
        quality={player.quality}
        queueCount={player.queue.length}
        isFav={isCurrentFav}
        onTogglePlay={player.toggle}
        onPrev={() => player.step(-1)}
        onNext={() => player.step(1)}
        onSeek={player.seek}
        onVolume={player.changeVolume}
        onCycleMode={player.cycleMode}
        onQuality={(q: QualityKey) => player.changeQuality(q)}
        onPlaybackRate={player.changePlaybackRate}
        onToggleQueue={() => setQueueOpen((v) => !v)}
        onOpenStage={() => openStageWithTransition()}
        stageOpen={stageOpen}
        onToggleFav={() => void library.toggleFavorite(player.currentRaw.current)}
        onShowError={() => setDiagnosticsOpen(true)}
        onRetry={() => player.retryCurrent()}
        onArtistClick={(name) => void catalog.openArtist(name)}
        verified={!!player.resolved?.verified}
        actualQuality={player.resolved?.quality ?? null}
        engine={player.resolved?.engine ?? null}
        substitute={
          player.resolved?.substitute
            ? `${PLATFORM_MAP[player.resolved.substitute.platform as keyof typeof PLATFORM_MAP]?.short ?? player.resolved.substitute.platform}·${player.resolved.substitute.name}`
            : null
        }
        sleepMinutes={sleepMinutes}
        onSleepMinutes={setSleepMinutes}
        onAddToQueue={() => {
          const t = player.currentRaw.current;
          if (t) addToQueue(t);
        }}
        onPlayTrack={playTrack}
        isNative={isNativeApp}
        overlayLyricOn={appSettings.floating.overlayLyric ?? false}
        onEnterPiP={pip.showButton ? () => void pip.enter() : undefined}
        pipInP={pip.inPiP}
        onToggleOverlayLyric={() => {
          const next = !(appSettings.floating.overlayLyric ?? false);
          saveSettings({ floating: { ...appSettings.floating, overlayLyric: next } });
          if (next) {
            /*
             * 开启时立刻确认权限：没有就第一时间拉系统授权页（对标网易云
             * 「点一下就能用」）。这里不弹确认框——用户点「桌面歌词」
             * 本身就是明确意图，再问一遍只会多一道门槛。
             */
            void (async () => {
              try {
                const mod = await import("@capacitor/core");
                const cap = mod?.Capacitor as unknown as {
                  Plugins?: Record<string, { canDrawOverlays?: () => Promise<{ allowed?: boolean }> }>;
                };
                const plugin = cap?.Plugins?.BackgroundAudio;
                const perm = await plugin?.canDrawOverlays?.();
                if (perm && perm.allowed === false) await requestNativeOverlayPermission();
              } catch {
                /* 非原生环境：什么都不做 */
              }
            })();
            notify("ok", "桌面歌词已开启：切到其它应用也能看到歌词");
          } else {
            notify("info", "桌面歌词已关闭");
          }
        }}
      />

      {floatingLyric && (
        <FloatingLyric
          track={player.currentTrack}
          lyrics={player.lyrics}
          currentTime={player.currentTime}
          isPlaying={player.isPlaying}
          onTogglePlay={player.toggle}
          onPrev={() => player.step(-1)}
          onNext={() => player.step(1)}
          onClose={() => {
            saveSettings({ floatingLyric: false });
          }}
          onOpenSettings={() => openSettingsSection("lyrics")}
          onSeekOffset={(offsetSec) => {
            player.seek(Math.max(0, player.currentTime + offsetSec));
          }}
        />
      )}

      {/* 移动端专属底部导航栏（发现 / 音乐库 / 我的 / 设置）。
          刻意不再传收藏/足迹数量做角标——存量统计不该占用导航注意力位 */}
      <MobileBottomNav
        currentView={catalog.view}
        onSelectView={navSelect}
      />

      <PlaylistPicker
        tracks={batchPlaylistTracks.length ? batchPlaylistTracks : (playlistTarget ? [playlistTarget] : [])}
        onClose={() => { setPlaylistTarget(null); setBatchPlaylistTracks([]); }}
        onAuthRequired={openAuthModal}
        onDone={(msg) => { notify("ok", msg); void library.loadPlaylists().then(setPlaylistCount); }}
      />

      {/* 列表行「更多」：统一歌曲操作面板（收藏 / 加入队列 / 分享 / 音质音源 / 加入歌单） */}
      {trackMenuTarget && (
        <TrackActionSheet
          track={toMusicInfo(trackMenuTarget)}
          isFav={library.favKeys.has(trackKey(trackMenuTarget.platformId, trackMenuTarget.id))}
          onToggleFav={() => void library.toggleFavorite(trackMenuTarget)}
          onAddToQueue={() => addToQueue(trackMenuTarget)}
          onCopyLink={() => {
            void navigator.clipboard
              ?.writeText(`在听：${trackMenuTarget.name} - ${trackMenuTarget.artists.map(a => a.name).join(" / ")}（${trackMenuTarget.album?.name || "单曲"}）· ${PLATFORM_MAP[trackMenuTarget.platformId]?.short ?? trackMenuTarget.platformId} 平台 · MusicHolo`)
              .catch(() => {});
            notify("ok", "已复制曲目信息");
          }}
          onOpenQualitySource={() => {
            const t = trackMenuTarget;
            setTrackMenuTarget(null);
            playTrack(t, false);
            notify("info", "正在按当前音质重新解析…");
          }}
          failed={player.failedKeys.has(trackKey(trackMenuTarget.platformId, trackMenuTarget.id))}
          onShowFailure={() => {
            // 失败曲目：从「更多」面板第一行进入诊断，
            // 列表行内只保留 14px 的视觉标记（热区太小，不能当按钮）
            setTrackMenuTarget(null);
            setDiagnosticsOpen(true);
          }}
          onClose={() => setTrackMenuTarget(null)}
        />
      )}
      <QueueDrawer
        isOpen={queueOpen}
        onClose={() => setQueueOpen(false)}
        queue={player.queue}
        currentKey={currentKey}
        isPlaying={player.isPlaying}
        onPlay={(i) => playTrack(player.queue[i], false)}
        onRemove={(i) => player.setQueue((prev) => prev.filter((_, idx) => idx !== i))}
        onDedupe={() => {
          const removed = player.dedupeQueue();
          if (removed > 0) notify("ok", `已移除 ${removed} 首重复曲目`);
          else notify("info", "队列中没有重复曲目");
        }}
        onClear={() => player.setQueue([])}
        onReorder={(from, to) =>
          player.setQueue((prev) => {
            if (from < 0 || from >= prev.length || to < 0 || to >= prev.length) return prev;
            const next = [...prev];
            const [moved] = next.splice(from, 1);
            next.splice(to, 0, moved);
            return next;
          })
        }
      />

      <LyricStage
        isOpen={stageOpen}
        onClose={() => closeStageWithTransition()}
        track={player.currentTrack}
        lyrics={player.lyrics}
        lyricLoadState={player.lyricLoadState}
        onRetryLyrics={player.retryLyrics}
        currentTime={player.currentTime}
        duration={player.duration}
        isPlaying={player.isPlaying}
        isResolving={player.isResolving}
        sourceName={player.resolved?.sourceName || sourceName}
        actualQuality={player.resolved?.quality ?? null}
        engine={player.resolved?.engine ?? null}
        lyricSource={player.lyricSource}
        isFav={isCurrentFav}
        onTogglePlay={player.toggle}
        onPrev={() => player.step(-1)}
        onNext={() => player.step(1)}
        onSeek={player.seek}
        onToggleFav={() => void library.toggleFavorite(player.currentRaw.current)}
        playMode={player.playMode}
        onCycleMode={() => player.cycleMode()}
        onOpenSettings={() => openSettingsSection("appearance")}
        queue={player.queue}
        currentKey={currentKey}
        onPlayQueueIndex={(i) => {
          const t = player.queue[i];
          if (t) playTrack(t, false);
        }}
        onRemoveQueueIndex={(i) => player.setQueue((prev) => prev.filter((_, idx) => idx !== i))}
        onClearQueue={() => player.setQueue([])}
        onReorderQueue={(from, to) =>
          player.setQueue((prev) => {
            if (from < 0 || from >= prev.length || to < 0 || to >= prev.length) return prev;
            const next = [...prev];
            const [moved] = next.splice(from, 1);
            next.splice(to, 0, moved);
            return next;
          })
        }
        getAudio={() => player.audioRef.current}
        primaryColor={activeTheme.primary}
        onChangeQuality={(q: QualityKey) => player.changeQuality(q)}
        onPlayTrack={playTrack}
      />

      {/* 开发校验：?stageprobe=1 直接渲染舞台场景探针（不依赖可播放曲目） */}
      <StageProbe />

      <ResolveDiagnosticsModal
        isOpen={diagnosticsOpen}
        failure={
          (player.failure ?? player.lastFailure)
            ? {
                code: (player.failure ?? player.lastFailure)!.code,
                error: (player.failure ?? player.lastFailure)!.detail,
                suggestions: (player.failure ?? player.lastFailure)!.suggestions,
                // 结构化尝试轨迹与匹配结论：一键诊断面板逐条展示
                attempts: ((player.failure ?? player.lastFailure)!.attempts ?? []).map((a) => ({
                  sourceId: null,
                  sourceName: a.sourceName,
                  quality: a.quality ?? null,
                  success: a.success,
                  error: a.error,
                  ms: a.ms,
                })),
                matchNote: (player.failure ?? player.lastFailure)!.matchNote,
              }
            : null
        }
        track={player.currentTrack}
        onClose={() => setDiagnosticsOpen(false)}
        onRetry128={() => {
          setDiagnosticsOpen(false);
          player.changeQuality("128k");
        }}
        onOpenSourceManager={() => {
          setDiagnosticsOpen(false);
          setHubOpen(true);
        }}
      />

      <SourceHubDrawer
        isOpen={hubOpen}
        onClose={() => {
          setHubOpen(false);
          void loadSources();
        }}
        activeSource={activeSource}
        sources={sources}
        onSourcesChanged={loadSources}
        onOpenAuth={openAuthModal}
        onOpenBench={() => {
          setHubOpen(false);
          setBenchOpen(true);
        }}
        onSelectActiveSource={(s) => {
          setActiveSource(s);
          activeSourceRef.current = s;
          notify("ok", MESSAGE.sourceAuthorized(s.name));
        }}
      />

      <AuditionBench
        isOpen={benchOpen}
        onClose={() => setBenchOpen(false)}
        sources={sources}
        activeSource={activeSource}
        defaultPlatform={catalog.platform}
        defaultSourceId={activeSource?.id ?? null}
        onSendToPlayer={(track) => {
          setBenchOpen(false);
          playTrack(track);
        }}
      />

      {authModalOpen && (
        <AuthModal
          isOpen
          resetToken={passwordResetToken}
          onClose={() => {
            setAuthModalOpen(false);
            setPasswordResetToken(null);
          }}
          onSuccess={handleAuthSuccess}
          onRecovered={() => {
            setAuthUser(null);
            notify("ok", "密码已重置，请使用新密码登录");
          }}
        />
      )}

      {toast && <Toast tone={toast.tone} text={toast.text} />}
    </div>
  );
}
