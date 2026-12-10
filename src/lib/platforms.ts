import type { MusicInfo, RawPlatformTrack } from "@/types/music";

// 客户端与服务端共用的平台与音源映射（无 Node 依赖）
export type PlatformId = "netease" | "qq" | "kugou" | "kuwo" | "migu" | "bilibili" | "qs";
export type QualityKey =
  | "128k"
  | "192k"
  | "320k"
  | "flac"
  | "hires"
  | "flac24bit"
  | "spatial"
  | "atmos"
  | "atmos_plus"
  | "master";
export type PlayMode = "order" | "single" | "shuffle" | "heartbeat";
/** 解析授权策略：指定单一音源 / 智能路由多源兜底 */
export type ResolveStrategy = "single" | "auto";

export interface PlatformMeta {
  id: PlatformId;
  name: string;
  short: string;
  /** LX 自定义源中的源 key：wy 网易云 / tx QQ / kg 酷狗 / kw 酷我 / mg 咪咕 */
  lxKey: string | null;
  color: string;
  /**
   * 同色但走 CSS 变量：仅用于「把平台色当文字色 / 浅底色」的场景。
   *
   * 平台色是饱和品牌色，放在深色底上当文字只有 2.6:1（例如网易云的 #c20c0c）。
   * 定义在 globals.css 里，深色主题下自动提亮一档；
   * 而「白字 + 平台色底」的徽标仍用 color（背景不需要提亮）。
   */
  cssColor: string;
  /** 是否已接入真实公开目录（搜索 / 榜单）。未接入时只作为音源解析平台，不提供目录 */
  catalog: boolean;
}

export const PLATFORMS: PlatformMeta[] = [
  { id: "netease", name: "网易云音乐", short: "网易云", lxKey: "wy", color: "#c20c0c", cssColor: "var(--holo-plat-netease, #c20c0c)", catalog: true },
  { id: "qq", name: "QQ音乐", short: "QQ", lxKey: "tx", color: "#31c27c", cssColor: "var(--holo-plat-qq, #31c27c)", catalog: true },
  { id: "kugou", name: "酷狗音乐", short: "酷狗", lxKey: "kg", color: "#2f80ed", cssColor: "var(--holo-plat-kugou, #2f80ed)", catalog: true },
  { id: "kuwo", name: "酷我音乐", short: "酷我", lxKey: "kw", color: "#e8a317", cssColor: "var(--holo-plat-kuwo, #e8a317)", catalog: true },
  { id: "migu", name: "咪咕音乐", short: "咪咕", lxKey: "mg", color: "#ff6a00", cssColor: "var(--holo-plat-migu, #ff6a00)", catalog: false },
  { id: "bilibili", name: "哔哩哔哩", short: "B站", lxKey: null, color: "#fb7299", cssColor: "var(--holo-plat-bilibili, #fb7299)", catalog: false },
  { id: "qs", name: "汽水音乐", short: "汽水", lxKey: "qs", color: "#8a2be2", cssColor: "var(--holo-plat-qs, #8a2be2)", catalog: false },
];

export const PLATFORM_MAP = PLATFORMS.reduce((acc, p) => {
  acc[p.id] = p;
  return acc;
}, {} as Record<PlatformId, PlatformMeta>);

export function getPlatform(id: string): PlatformMeta | undefined {
  return PLATFORMS.find((p) => p.id === id);
}

export const ALL_PLATFORM_IDS: PlatformId[] = PLATFORMS.map((p) => p.id);

export const LX_KEY_TO_PLATFORM: Record<string, PlatformId | "qs"> = {
  wy: "netease",
  tx: "qq",
  kg: "kugou",
  kw: "kuwo",
  mg: "migu",
  qs: "qs",
};

export const QUALITY_OPTIONS: { value: QualityKey; label: string }[] = [
  { value: "128k", label: "标准 128k" },
  { value: "192k", label: "中品 192k" },
  { value: "320k", label: "高品质 320k" },
  { value: "flac", label: "无损 FLAC" },
  { value: "hires", label: "Hi-Res" },
  { value: "flac24bit", label: "Hi-Res 24bit" },
  { value: "spatial", label: "空间音频" },
  { value: "atmos", label: "杜比全景声" },
  { value: "atmos_plus", label: "Atmos+" },
  { value: "master", label: "母带" },
];

export const QUALITY_PRIORITY: QualityKey[] = [
  "master",
  "atmos_plus",
  "atmos",
  "flac24bit",
  "hires",
  "spatial",
  "flac",
  "320k",
  "192k",
  "128k",
];

export const FALLBACK_COVER = "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=400";

export function trackKey(platform: string, id: string): string {
  return `${platform}:${id}`;
}

function pad(n: number): string {
  return n.toString().padStart(2, "0");
}

export function formatInterval(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

/**
 * 将规范化 musicInfo 转换为 LX 音源约定的 musicInfo 结构。
 * 保留平台原生 ID：songmid(wy/tx/kw) / hash(kg) / copyrightId(mg) / albumId 等。
 */
export function toLxMusicInfo(m: MusicInfo, qualitys: string[] = []) {
  const np: Record<string, any> = m.nativeParams ?? {};
  const lxKey = getPlatform(m.platform)?.lxKey ?? null;
  const canonicalId = String(
    m.platform === "kugou"
      ? np.hash ?? m.id
      : m.platform === "migu"
      ? np.copyrightId ?? m.id
      : np.songmid ?? np.rid ?? m.id
  );
  const hash = String(np.hash ?? (m.platform === "kugou" ? m.id : ""));
  const albumId = String(np.albumId ?? np.albumid ?? np.albummid ?? np.albumMid ?? "");
  const albumMid = String(np.albumMid ?? np.albummid ?? "");
  const strMediaMid = String(np.strMediaMid ?? np.media_mid ?? np.mediaMid ?? np.songmid ?? "");
  const copyrightId = String(np.copyrightId ?? (m.platform === "migu" ? m.id : ""));

  return {
    // 先保留目录适配器获取的全部平台原生字段
    ...np,
    // 常见脚本跨版本兼容别名
    id: canonicalId,
    songId: canonicalId,
    songmid: canonicalId,
    mid: canonicalId,
    // 可选原生字段缺失时用 undefined：空字符串会遮住音源脚本的 ?? songmid 回退。
    hash: hash || undefined,
    copyrightId,
    name: m.name,
    singer: m.artist,
    artist: m.artist,
    albumName: m.album,
    album: m.album,
    albumId,
    albumMid,
    albummid: albumMid,
    strMediaMid,
    media_mid: strMediaMid,
    interval: formatInterval(m.duration),
    duration: m.duration,
    durationMs: Math.round(m.duration * 1000),
    img: m.picUrl,
    pic: m.picUrl,
    source: lxKey,
    // LX Scheme 文档要求 types 为对象数组；酷狗的每个音质对象携带 hash
    types: qualitys.map((q) => ({
      type: q,
      size: null,
      ...(m.platform === "kugou" && hash ? { hash } : {}),
    })),
    typeUrl: {},
  };
}

/** 封面统一升级为 https，避免 https 页面下的混合内容拦截导致封面空白 */
export function secureImageUrl(url?: string | null): string {
  const u = (url || "").trim();
  if (!u) return FALLBACK_COVER;
  if (u.startsWith("//")) return `https:${u}`;
  if (u.startsWith("http://")) return `https://${u.slice(7)}`;
  return u;
}

export function toMusicInfo(raw: RawPlatformTrack): MusicInfo {
  return {
    id: raw.id,
    platform: raw.platformId,
    name: raw.name,
    artist: (raw.artists || []).map((a) => a?.name).filter(Boolean).join(" / ") || "未知歌手",
    album: raw.album?.name || "未知专辑",
    // 未知时长记为 0（不再默认 240），避免误导体积↔时长身份校验
    duration: raw.duration || 0,
    picUrl: secureImageUrl(raw.picUrl || raw.album?.picUrl),
    nativeParams: raw.nativeParams || {},
  };
}
