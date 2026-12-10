/**
 * Music Holo · 常量字典
 * ------------------------------------------------------------------
 * 全站文案 / 枚举 / 路由 / 配置的唯一来源。禁止在组件内硬编码中文串与魔法值。
 */

/** API 路由字典 */
export const API = {
  search: "/api/music/search",
  charts: "/api/music/charts",
  lyric: "/api/music/lyric",
  comments: "/api/music/comments",
  artist: "/api/music/artist",
  album: "/api/music/album",
  playlistImport: "/api/music/playlist-import",
  proxy: "/api/music/proxy",
  alternates: "/api/music/alternates",
  sources: "/api/sources",
  sourceImport: "/api/sources/import",
  resolve: "/api/sources/resolve",
  user: "/api/user",
  health: "/api/health",
} as const;

/** 视图标识
 *  IA 信息架构（2024-12 重构）：
 *  - discover 推荐/发现音乐：轮播图、每日推荐、心动模式、雷达歌单、漫游、
 *    相似歌曲、相似艺人、每日博客、猜你喜欢、推荐歌单
 *  - library  音乐库：排行榜、歌单、情歌/华语/欧美等风格频道、歌手专区
 *  - me       个人中心：最近播放、收藏、我的歌单
 *  - settings 设置中心：主题风格、歌词、播放偏好
 *  - search / artist 为隐式视图（由搜索、点击歌手进入，不在导航中占位）
 */
export const VIEW = {
  discover: "discover",
  library: "library",
  me: "me",
  settings: "settings",
  search: "search",
  favorites: "favorites",
  history: "history",
  artist: "artist",
} as const;
export type ViewKey = (typeof VIEW)[keyof typeof VIEW];

/** 个人中心的内部页签 */
export const ME_TAB = {
  history: "history",
  favorites: "favorites",
  playlists: "playlists",
} as const;
export type MeTabKey = (typeof ME_TAB)[keyof typeof ME_TAB];

/** 最近播放的视图模式
 * - recent 时间线：按播放时间倒序的歌曲列表（同一首歌只占一条）
 * - top    听歌排行：按窗口内播放次数倒序的排行
 *
 * 两个视图共用同一套「统计口径」：只统计窗口内（最近一周 / 最近一月）的记录，
 * 且跨音源、跨平台按「歌名 + 歌手」合并为同一首歌，不区分渠道来源。
 */
export const HISTORY_MODE = {
  recent: "recent",
  top: "top",
} as const;
export type HistoryMode = (typeof HISTORY_MODE)[keyof typeof HISTORY_MODE];

/** 统计时间窗口 */
export const HISTORY_WINDOW = {
  week: "week",
  month: "month",
} as const;
export type HistoryWindow = (typeof HISTORY_WINDOW)[keyof typeof HISTORY_WINDOW];

/** 最近播放文案 */
export const HISTORY_TEXT = {
  tabRecent: "最近播放",
  tabTop: "听歌排行",
  /** 时间线：最近一周 · 共 12 首歌 · 第 1 / 1 页 */
  timeline: (window: string, total: number, page: number, totalPages: number) =>
    `${window} · 共 ${total} 首歌 · 第 ${page} / ${totalPages} 页`,
  /** 听歌排行：最近一周 · 共 8 首 · 累计播放 36 次 */
  top: (window: string, total: number, plays: number) =>
    `${window} · 共 ${total} 首 · 累计播放 ${plays} 次`,
  prev: "上一页",
  next: "下一页",
  /** 单条流水的合并次数徽标 */
  playTimes: (n: number) => `窗口内播放 ${n} 次`,
  mergingHint: "同一首歌只显示一次，跨音源按歌名 + 歌手合并，不区分渠道来源",
  statsHint: "统计窗口内的播放次数并排序：同一首歌听得越多排得越前",
  windowLabel: (w: HistoryWindow) => (w === HISTORY_WINDOW.week ? "最近一周" : "最近一月"),
} as const;

/** 视图元信息（导航 / 标题 / 空态文案集中定义） */
export const VIEW_META: Record<
  ViewKey,
  { label: string; title: string; emptyText: string; emptyHint: string }
> = {
  discover: {
    label: "推荐 / 发现音乐",
    title: "实时热榜",
    emptyText: "暂无榜单数据",
    emptyHint: "该平台公开目录暂未返回结果，可切换其他榜单或平台",
  },
  library: {
    label: "音乐库",
    title: "排行榜 · 风格频道",
    emptyText: "暂无榜单数据",
    emptyHint: "选择左侧榜单或风格频道，即可浏览对应曲目池",
  },
  me: {
    label: "个人中心",
    title: "我的音乐",
    emptyText: "暂无内容",
    emptyHint: "播放、收藏或建歌单后，都会出现在这里",
  },
  settings: {
    label: "设置中心",
    title: "偏好设置",
    emptyText: "",
    emptyHint: "",
  },
  search: {
    label: "搜索结果",
    title: "搜索",
    emptyText: "输入歌曲或歌手并回车",
    emptyHint: "同一个搜索模块会并行适配多个平台目录，结果均来自平台实时接口",
  },
  favorites: {
    label: "我的收藏",
    title: "我的收藏",
    emptyText: "还没有收藏",
    emptyHint: "在列表中点击心形图标即可收藏，数据保存在本地数据库",
  },
  history: {
    label: "播放历史",
    title: "播放历史",
    emptyText: "暂无播放记录",
    emptyHint: "播放过的曲目会自动记录，可随时清空",
  },
  artist: {
    label: "歌手主页",
    title: "热门歌曲",
    emptyText: "正在加载歌手热门歌曲…",
    emptyHint: "点击任意歌手名可进入其主页",
  },
};

/** 解析策略字典 */
export const RESOLVE_STRATEGY = {
  single: {
    id: "single",
    label: "指定音源",
    desc: "仅使用当前已授权音源，失败即报错",
  },
  auto: {
    id: "auto",
    label: "智能路由",
    desc: "按顺序尝试所有支持该平台的音源与公开直链",
  },
} as const;

/** 播放模式字典 */
export const PLAY_MODE = {
  order: { id: "order", label: "顺序播放", desc: "按当前队列次序循环播放全部曲目" },
  single: { id: "single", label: "单曲循环", desc: "反复循环播放当前曲目，沉浸精听" },
  shuffle: { id: "shuffle", label: "随机播放", desc: "随机打乱队列次序，带来源源不断惊喜" },
  heartbeat: { id: "heartbeat", label: "心动模式", desc: "基于收藏歌曲与风格偏好，算法智能漫游推荐" },
} as const;

/** 统一提示文案 */
export const MESSAGE = {
  sourceAuthorized: (name: string) => `已授权生效：${name}`,
  themeChanged: (name: string) => `全息主题已切换：${name}`,
  sessionRestored: (n: number) => `已恢复上次会话：${n} 首队列`,
  favAdded: "已加入我的收藏",
  favRemoved: "已取消收藏",
  historyCleared: "播放历史已清空",
  qualityChanging: (q: string) => `正在以 ${q} 重新解析`,
  fallbackOn: "已开启平台公开直链兜底",
  fallbackOff: "已关闭公开直链兜底（仅用自定义音源）",
  autoplayBlocked: "浏览器阻止自动播放，请点击播放按钮",
  linkExpired: "音频直链已失效，正在尝试备用通道",
  channelSwitched: "当前直链不可用，已自动切换备用通道",
  linkExhausted: (n: number) => `音频直链已失效，且所有备用通道均无法播放（已尝试 ${n} 条）`,
  crossPlatform: (platform: string, name: string) =>
    `${platform} 无可用通道，已换源至网易云「${name}」`,
} as const;

/** 数据流步骤说明（发现页 / 侧栏共用） */
export const DATA_FLOW_STEPS = [
  { step: "01", label: "平台目录", desc: "多平台搜索与榜单适配器" },
  { step: "02", label: "原生 ID", desc: "保留 songmid / hash 等平台标识" },
  { step: "03", label: "授权音源", desc: "LX 脚本解析临时直链" },
  { step: "04", label: "统一播放", desc: "探针校验后交付播放器" },
] as const;

/** 本地存储键 */
export const STORAGE_KEY = {
  settings: "music-holo-settings-v1",
  session: "music-holo-session-v1",
} as const;

/** 超时与限额（毫秒 / 条数） */
export const LIMIT = {
  resolveTimeout: 25_000,
  searchPageSize: 15,
  chartPageSize: 50,
  queueMax: 200,
  toastDuration: 2_800,
  commentLimit: 20,
  /** 个人中心分页：每页曲目数 / 分页条最多显示的分页块 */
  mePageSize: 30,
  pagerWindow: 5,
  /** 「最爱听」一次性取回的排行条数 */
  topTracksLimit: 200,
  /**
   * 媒体容灾与移动端后台策略
   * ------------------------------------------------------------------
   * 后台单曲失败后的自动跳过间隔：页面被冻结时定时器会被立即触发，
   * 若不节流，整队列会在用户看不见时飞快空转掉（每首都要重新解析 + 拉流）。
   */
  autoSkipDefaultSec: 30,
  /** 判定「播放中断」的时间窗口：切走这么久之内还没恢复播放才算掉线 */
  stallWindowMs: 3 * 60_000,
} as const;
