import { useCallback, useSyncExternalStore } from "react";
import type { QualityKey, PlayMode, ResolveStrategy } from "./platforms.ts";
import {
  DEFAULT_FLOATING_SETTINGS,
  readLegacyFloatingSettings,
  type FloatingLyricSettings,
} from "./floatingLyric.ts";
import { DEFAULT_CLIENT_CONFIG } from "./defaultConfig.ts";
import { LYRIC_SCENE_LIST, type LyricSceneId } from "./lyricScene.ts";
import { EQ_PRESET_IDS, DEFAULT_EQ_PRESET, type EqPresetId } from "./audioEq.ts";
import { getSyncManager } from "./sync.ts";

/**
 * 舞台歌词配色 key（与浮窗歌词色板共用一套体系，见 floatingLyric.FLOATING_COLOR_STYLES）。
 * "scene" 是哨兵值 = 跟随所选场景；其余 8 色是用户强制自选。
 */
export type StageLyricColorKey =
  | "scene"
  | "cyan"
  | "crimson"
  | "gold"
  | "aurora"
  | "white"
  | "violet"
  | "emerald"
  | "sunset";

/** 舞台歌词字体 key（与浮窗字体栈共用，见 floatingLyric.FLOATING_FONT_OPTIONS）；"" = 跟随场景形态 */
export type StageLyricFontKey = "rounded" | "song" | "calligraphy" | "system" | "mono";
/** 合法字体集合（normalize 白名单） */
const STAGE_FONTS: ReadonlySet<string> = new Set(["rounded", "song", "calligraphy", "system", "mono"]);
/** 合法配色集合（normalize 白名单，"scene" = 跟随场景） */
const STAGE_COLORS: ReadonlySet<string> = new Set([
  "scene", "cyan", "crimson", "gold", "aurora", "white", "violet", "emerald", "sunset",
]);

/**
 * 授权与偏好持久化
 * 设计原则（按需求）：各项权限授权自动化、持久化，默认信任可行授权，无需用户逐次操作。
 * - 音源域名/网络访问：默认自动信任（宿主在服务端代理执行，不弹确认框）
 * - 解析策略、音质、试听台选择：写入 localStorage，跨会话保留
 */

export type HoloThemeId = "crimson" | "prism" | "aurora";

/**
 * 明暗外观
 * - system：跟随系统（Android / iOS / 桌面的 prefers-color-scheme）
 * - light / dark：用户显式锁定
 *
 * 之所以有显式项而不只跟随系统：夜间开车/床头使用时用户会想要固定深色，
 * 而白天分享屏幕演示时需要固定浅色。
 */
export type HoloScheme = "system" | "light" | "dark";

export interface PersistedSettings {
  visualTheme: HoloThemeId;
  /** 明暗外观：system / light / dark */
  colorScheme: HoloScheme;
  strategy: ResolveStrategy;
  quality: QualityKey;
  /**
   * 按网络类型自动选择音质。
   *
   * 开启后：WiFi / 5G 用无损，4G 用 320k，2G/3G 与省流量模式用 128k。
   * 实测无损约 1660 kbps、高品质约 321 kbps，相差约 5 倍，移动数据下
   * 固定无损既烧流量也更容易因带宽不足而卡顿。
   * 用户在音质菜单里手动选过档位即视为锁定，自动策略随即让位。
   */
  autoQuality: boolean;
  /** 自动信任音源脚本的网络请求（不再逐域名确认） */
  autoTrustSources: boolean;
  /** 自定义音源全部失败时自动启用平台公开直链兜底 */
  publicFallback: boolean;
  /** 音量（0~1） */
  volume: number;
  /** 播放模式 */
  playMode: PlayMode;
  /** 播放倍速 */
  playbackRate: number;
  /**
   * 队列播到最后一首后是否自动续播相似歌曲（订单模式）。
   * 关闭则保持原来的顺序循环（回到队列第一首）。
   */
  autoContinue: boolean;
  /**
   * 音效均衡器预设（Web Audio 三段 EQ）：
   * 只影响输出音色，不改动频谱可视化数据源之外的任何链路。
   */
  eqPreset: EqPresetId;
  /** 是否启用桌面悬浮歌词 */
  floatingLyric: boolean;
  /** 悬浮歌词美学与后台保活配置（与设置中心共用同一份） */
  floating: FloatingLyricSettings;
  /**
   * 舞台场景（场景 = 总纲）：一名多用——同时决定全屏背景层、左视觉实体、
   * 动效预算与歌词配色/形态（见 lyricScene.STAGE_TOTAL）。
   * auto = 按曲名/歌手线索启发式匹配（guessScene），可随时手动固定。
   * 旧版 stageVisualMode（舞台形态）与 lyricScene（氛围包）两个维度已并入本字段。
   */
  stageScene: LyricSceneId;
  /**
   * 装饰动效档位（全局硬开关，叠加在场景动效预算之上）：
   *   on   = 场景默认（播放时最多 1 个动效源）
   *   lite = 微档：循环动画放慢到约 2 倍周期，省电
   *   off  = 静档：零循环动画（含粒子/3D），只保留切换瞬间的过渡
   * 系统 prefers-reduced-motion 下 on/lite 一律按 off 处理（CSS 层自动生效）。
   */
  motionTier: "on" | "lite" | "off";
  /** 全屏歌词字号档位（0 小 ~ 3 特大） */
  stageLyricSize: number;
  /** 是否显示双语歌词译文 */
  stageShowTranslation: boolean;
  /** 全屏歌词是否启用「逐字颜色流转」（卡拉OK 式逐字染色） */
  stageWordFlow: boolean;
  /**
   * 随歌曲波动：当前句歌词随真实频谱律动（低频缩放 / 中频光晕 / 高频字距），
   * 数据与 3D 声场共用同一个 AnalyserNode。
   */
  stageLyricWave: boolean;
  /**
   * 舞台动效速度倍率：作用在全部 CSS 循环动画（Web Animations playbackRate）
   * 与 WebGL 视觉 pace 上。0.5 慢速 ~ 2 迅捷，默认 1 标准。
   */
  stageAnimSpeed: number;
  /**
   * 自定义歌词背景图（用户上传，dataURL 持久化）：设置后铺满舞台作歌词背景，
   * 场景背景层自动让位；留空 = 跟随所选场景的默认背景。
   */
  stageBgDataUrl: string;
  /** 自定义背景图是否启用 Ken Burns 缓推动画（关 = 静态展示） */
  stageBgMotion: boolean;
  /**
   * 动态背景模型（对齐 22 号稿）——背景来源与运动方式独立于舞台场景总纲：
   *   photo       动态照片：用户上传图片持续运动（暂停歌曲默认不冻结）
   *   timemachine 时光机：随播放时间在场景库中切换背景
   *   static      静态封面：背景不运动（用户手动静态降级）
   */
  stageBgMode: "photo" | "timemachine" | "static";
  /** 动态照片运动方式：呼吸推近 / 左右漫游 / 视差漂移 / 轻微环绕 */
  stageBgPreset: "breathe" | "drift" | "parallax" | "orbit";
  /** 运动强度 0.1 ~ 1，控制推拉幅度与位移量 */
  stageBgIntensity: number;
  /** 背景运动速度倍率 0.5 ~ 2（与全局动效速度独立） */
  stageBgSpeed: number;
  /** 光晕流动开关 */
  stageBgLight: boolean;
  /** 粒子漂浮开关 */
  stageBgParticles: boolean;
  /** 焦点坐标 0~100（0,0 左上；100,100 右下），决定背景取景中心 */
  stageBgFocusX: number;
  stageBgFocusY: number;
  /** 暂停歌曲时背景是否继续运动（默认开，符合 22 号稿「背景默认持续运动」） */
  stageBgContinueWhenPaused: boolean;
  /**
   * 歌词配色跟随场景：开 → 卡拉OK 逐字渐变与歌词光晕用所选场景的高光双色
   * （最抢眼的当前句也参与氛围）；关 → 回退全局主题色 / 用户自选歌词色。
   */
  lyricSceneColor: boolean;
  /**
   * 舞台歌词配色（用户自选，覆盖场景默认色）：省略/空 = 跟随所选场景配色；
   * 填浮窗歌词色板中的任意色 key（cyan/crimson/gold/aurora/white/violet/emerald/sunset）
   * = 强制使用该配色。即「场景配色只是默认值，用户可永久改掉」。
   */
  stageLyricColorKey?: StageLyricColorKey | "";
  /**
   * 舞台歌词字体（用户自选，覆盖场景默认形态字体）：省略/空 = 跟随场景形态字体；
   * 填字体 key（rounded/song/calligraphy/system/mono）= 全场景统一用该字体。
   * 字距/字重/入场动效仍由场景形态给出——只换「字形」不换「性格」，零网络字体。
   */
  stageLyricFont?: StageLyricFontKey | "";
  /**
   * 歌词形态跟随场景：开 → 全屏歌词页的字体/字距/字重/当前句强调/入场动效
   * 用所选场景绑定的「歌词形态」（见 lyricScene.LYRIC_FORMS）；
   * 关 → 回退系统默认排版（固定 700/400 字重、无动效）。
   */
  lyricSceneForm: boolean;
  /** 个性化称呼：用于「XXX 的专属雷达」等推荐标题 */
  nickname: string;
  /**
   * 服务器地址（安卓 APK 专用）
   * ------------------------------------------------------------------
   * 网页版永远同源，用不到这个字段；但 APK 里的 WebView 加载的是远端地址，
   * 一旦那台服务器换了 IP / 换了隧道域名，App 就会白屏打不开、只能重装。
   * 把这个地址做成可配置项后，用户在「设置 → 启动地址」里改一行就能救回来。
   *
   * 空串 = 跟随 APK 打包时写入的默认地址（浏览器环境恒为空串，行为完全不变）。
   */
  serverUrl: string;
}

/** 会话续播快照：队列 + 当前曲目（不含临时直链，重新打开时按需重新解析） */
export interface SessionSnapshot {
  queue: unknown[];
  current: unknown | null;
  savedAt: number;
  /**
   * 上次播到第几秒（冷启动续播用）。
   * 存的是「暂停/关闭那一刻」的进度，不是实时进度 —— 实时写会每 250ms 刷一次
   * localStorage，既费电又磨损闪存。运行期进度由独立的 pg 键承载。
   */
  positionSec?: number;
}

/** 冷启动续播的播放进度键（与队列快照分开存，避免高频写入整个队列） */
const SESSION_PROGRESS_KEY = "music-holo-session-progress-v1";
/** 超过这个时长的进度才值得记住（小于 10 秒等于刚点开，续播没意义） */
export const RESUME_MIN_POSITION_SEC = 10;
/** 距离结尾不足这个秒数的不记（等于听完了，下次应从这首歌开头开始） */
export const RESUME_TAIL_TOLERANCE_SEC = 8;

const SESSION_KEY = "music-holo-session-v1";
/** 安卓壳的服务器地址覆盖项：单独存，避免被设置大对象的重置/迁移冲掉 */
const SERVER_URL_KEY = "music-holo-server-url-v1";
/** 服务器地址白名单：只允许 http/https，且不允许注入控制字符 */
const SERVER_URL_MAX = 300;

/** 读取「用户自定义服务器地址」；空串 = 跟随打包内置地址 */
export function loadServerUrlOverride(): string {
  if (typeof window === "undefined") return "";
  try {
    const raw = window.localStorage.getItem(SERVER_URL_KEY);
    return sanitizeServerUrl(raw) ?? "";
  } catch {
    return "";
  }
}

/** 保存「用户自定义服务器地址」；传空串 = 恢复默认 */
export function saveServerUrlOverride(url: string): void {
  if (typeof window === "undefined") return;
  try {
    const clean = sanitizeServerUrl(url);
    if (!clean) window.localStorage.removeItem(SERVER_URL_KEY);
    else window.localStorage.setItem(SERVER_URL_KEY, clean);
  } catch {
    /* 配额错误不影响播放 */
  }
}

/**
 * 规整用户输入的服务器地址：
 * - 自动补 http://（用户通常只输 IP:端口）
 * - 只接受 http / https，其余（javascript: / file: / data:）一律判非法
 * - 去掉尾部斜杠与首尾空白
 * 返回 null 表示非法，调用方应给出提示。
 */
export function sanitizeServerUrl(input: string | null | undefined): string | null {
  if (typeof input !== "string") return null;
  let s = input.trim();
  if (!s) return "";
  if (s.length > SERVER_URL_MAX) return null;
  if (!/^https?:\/\//i.test(s)) {
    // 只补 http://，不自动补 https：局域网场景绝大多数是明文 http
    if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return null; // 其它协议直接拒绝
    s = `http://${s}`;
  }
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    // 去掉末尾斜杠，保留可能存在的子路径（隧道域名通常无子路径）
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

export function loadSession(): SessionSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionSnapshot;
    if (!Array.isArray(parsed.queue)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(snapshot: Omit<SessionSnapshot, "savedAt">) {
  if (typeof window === "undefined") return;
  try {
    // 队列上限 200 首，避免 localStorage 膨胀
    const queue = snapshot.queue.slice(0, 200);
    window.localStorage.setItem(SESSION_KEY, JSON.stringify({ ...snapshot, queue, savedAt: Date.now() }));
  } catch {
    /* 忽略配额错误 */
  }
}

/* ------------------------ 冷启动续播进度 ------------------------ */

/**
 * 记下「当前播到第几秒」，供下次冷启动续播。
 *
 * 写入时机是页面隐藏 / 卸载 / 暂停（见 usePlayer 的调用点），不是每帧。
 * 判据：
 *  - 小于 10 秒：用户刚点开就关了，从头开始更符合直觉
 *  - 距离结尾不足 8 秒：这首已经听完了，下次应从开头重放
 */
export function savePlaybackProgress(title: string, positionSec: number, durationSec: number): void {
  if (typeof window === "undefined") return;
  if (!title) return;
  if (!Number.isFinite(positionSec) || !Number.isFinite(durationSec) || durationSec <= 0) return;
  if (positionSec < RESUME_MIN_POSITION_SEC) return;
  if (durationSec - positionSec < RESUME_TAIL_TOLERANCE_SEC) return;
  try {
    window.localStorage.setItem(
      SESSION_PROGRESS_KEY,
      JSON.stringify({ title, positionSec: Math.floor(positionSec), savedAt: Date.now() })
    );
  } catch {
    /* 忽略配额错误 */
  }
}

/** 读取冷启动续播进度；标题对不上（换了歌）则作废 */
export function loadPlaybackProgress(title: string): number {
  if (typeof window === "undefined") return 0;
  if (!title) return 0;
  try {
    const raw = window.localStorage.getItem(SESSION_PROGRESS_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { title?: string; positionSec?: number };
    if (parsed?.title !== title) return 0;
    const pos = parsed.positionSec;
    return typeof pos === "number" && Number.isFinite(pos) && pos > 0 ? pos : 0;
  } catch {
    return 0;
  }
}

/** 清除续播进度（用户从头播放、或切了歌） */
export function clearPlaybackProgress(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SESSION_PROGRESS_KEY);
  } catch {
    /* 忽略 */
  }
}

const STORAGE_KEY = "music-holo-settings-v1";

/**
 * 客户端默认偏好。
 *
 * 字面量统一从 defaultConfig.ts 取（全站唯一的默认值事实来源），
 * 这里只负责把浮窗子对象拼进来 —— 两者分属不同模块，各自定义一次就
 * 会漂移（改了一处忘了另一处，用户拿到的是半新半旧的初始状态）。
 */
export const DEFAULT_SETTINGS: PersistedSettings = {
  ...DEFAULT_CLIENT_CONFIG,
  floating: { ...DEFAULT_FLOATING_SETTINGS },
};

/** 兼容历史字段：确保 floating 始终是完整对象 */
function normalize(raw: Partial<PersistedSettings>): PersistedSettings {
  // 旧版两维（stageVisualMode 舞台形态 + lyricScene 氛围包）→ 一维 stageScene 总纲的迁移映射
  type LegacyRaw = Partial<PersistedSettings> & {
    stageVisualMode?: "holo" | "vinyl" | "minimal" | "pure" | "galaxy";
    lyricScene?: string;
  };
  // 场景库收敛后已下架的场景：一律归入就近的星轨全息，保证旧 localStorage 值合法
  const RETIRED_SCENES = new Set<string>([
    "forest", "ginkgo", "shore", "dusk", "blossom", "rain", "sakura", "cyber",
    "neontown", "starnight", "abyss", "snow", "fireworks",
  ]);
  /**
   * 合法场景白名单直接由场景库推导，不再手写字符串数组。
   * 之前这里硬编码了两份 ["auto","orbit","tape","nebula","pure"]，
   * 新增场景时忘了同步，结果用户选了新场景、一刷新就被判为非法值打回星轨全息。
   */
  const VALID_SCENES: ReadonlySet<string> = new Set<string>([
    "auto",
    ...LYRIC_SCENE_LIST.map((scene) => scene.id),
  ]);
  const legacy = raw as LegacyRaw;
  let migratedScene: LyricSceneId | undefined;
  if (legacy.stageScene === undefined && (legacy.stageVisualMode !== undefined || legacy.lyricScene !== undefined)) {
    // 优先级：用户显式选过舞台形态 → 迁移为等价场景；否则沿用氛围包选择（含 auto）
    const byMode: Record<string, LyricSceneId> = {
      holo: "orbit", // 星轨全息 = 全息声核左视觉
      galaxy: "nebula", // 深空星云 = 星河可视化左视觉
      vinyl: "tape", // 暖金磁带 = 黑胶唱片左视觉
      minimal: "orbit", // 极简光影 → 就近落位（场景库已收敛）
      pure: "pure", // 纯歌词
    };
    migratedScene = legacy.stageVisualMode ? byMode[legacy.stageVisualMode] : (legacy.lyricScene as LyricSceneId);
    // 旧氛围包选择也可能是已下架场景 ID，同样归入星轨全息
    if (migratedScene && RETIRED_SCENES.has(migratedScene)) {
      migratedScene = "orbit";
    }
    // 旧值若不在新场景库内，同样回落
    if (migratedScene && !VALID_SCENES.has(migratedScene)) {
      migratedScene = "orbit";
    }
  }
  // 已下架场景（旧氛围包选择直接存进 stageScene 的情况）统一归入星轨全息
  let sceneValue = raw.stageScene;
  if (typeof sceneValue === "string" && RETIRED_SCENES.has(sceneValue)) {
    sceneValue = "orbit";
  }
  // 持久化的 stageScene 必须始终合法：不在新库即回落星轨全息
  if (sceneValue !== undefined && (typeof sceneValue !== "string" || !VALID_SCENES.has(sceneValue))) {
    sceneValue = "orbit";
  }
  const merged: PersistedSettings = {
    ...DEFAULT_SETTINGS,
    ...raw,
    ...(migratedScene ? { stageScene: migratedScene } : {}),
    ...(sceneValue !== raw.stageScene && sceneValue ? { stageScene: sceneValue as LyricSceneId } : {}),
    // 速度倍率夹取到合法区间，防止手改 localStorage 写入异常值
    stageAnimSpeed: Math.min(2, Math.max(0.5, typeof raw.stageAnimSpeed === "number" ? raw.stageAnimSpeed : 1)),
    // 自定义背景图：非字符串 → 空；超 ~2MB 的 dataURL 视为异常数据丢弃（防 localStorage 膨胀）
    // 均衡器预设：白名单外的手改值一律回落"原声"
    eqPreset: EQ_PRESET_IDS.includes(raw.eqPreset as EqPresetId)
      ? (raw.eqPreset as EqPresetId)
      : DEFAULT_EQ_PRESET,
    // 自动续播：布尔强转，缺省开
    autoContinue: raw.autoContinue !== false,
    stageBgDataUrl:
      typeof raw.stageBgDataUrl === "string" && raw.stageBgDataUrl.length <= 2_800_000 ? raw.stageBgDataUrl : "",
    stageBgMotion: raw.stageBgMotion !== false,
    // 动态背景模型迁移：旧 stageBgMotion=false 且已上传图片 → 静态封面；
    // 否则沿用旧数据；未显式设置时按默认时光机，避免旧用户背景突然变成动态照片。
    stageBgMode: (() => {
      if (typeof raw.stageBgMode === "string" && ["photo", "timemachine", "static"].includes(raw.stageBgMode)) {
        return raw.stageBgMode as PersistedSettings["stageBgMode"];
      }
      if (typeof raw.stageBgDataUrl === "string" && raw.stageBgDataUrl.length > 0) {
        return raw.stageBgMotion === false ? "static" : "photo";
      }
      return "timemachine";
    })(),
    stageBgPreset: (() => {
      if (typeof raw.stageBgPreset === "string" && ["breathe", "drift", "parallax", "orbit"].includes(raw.stageBgPreset)) {
        return raw.stageBgPreset as PersistedSettings["stageBgPreset"];
      }
      return "breathe";
    })(),
    stageBgIntensity:
      typeof raw.stageBgIntensity === "number" && raw.stageBgIntensity >= 0.1 && raw.stageBgIntensity <= 1
        ? raw.stageBgIntensity
        : 0.6,
    // 独立背景速度：旧用户未设置时沿用全局动效速度（夹取到合法区间），避免两处速度不一致
    stageBgSpeed:
      typeof raw.stageBgSpeed === "number"
        ? Math.min(2, Math.max(0.5, raw.stageBgSpeed))
        : Math.min(2, Math.max(0.5, typeof raw.stageAnimSpeed === "number" ? raw.stageAnimSpeed : 1)),
    stageBgLight: raw.stageBgLight !== false,
    stageBgParticles: raw.stageBgParticles !== false,
    stageBgFocusX:
      typeof raw.stageBgFocusX === "number" ? Math.min(100, Math.max(0, raw.stageBgFocusX)) : 50,
    stageBgFocusY:
      typeof raw.stageBgFocusY === "number" ? Math.min(100, Math.max(0, raw.stageBgFocusY)) : 50,
    stageBgContinueWhenPaused: raw.stageBgContinueWhenPaused !== false,
    // 舞台歌词字体/配色自选：白名单外的手改值一律回落「跟随场景」，且合并时剥离 undefined 差异
    stageLyricFont:
      typeof raw.stageLyricFont === "string" && STAGE_FONTS.has(raw.stageLyricFont)
        ? (raw.stageLyricFont as StageLyricFontKey)
        : "",
    stageLyricColorKey:
      typeof raw.stageLyricColorKey === "string" && STAGE_COLORS.has(raw.stageLyricColorKey)
        ? (raw.stageLyricColorKey as StageLyricColorKey)
        : "scene",
    floating: normalizeFloating(raw.floating),
    // 明暗外观：白名单外的脏值一律回落「跟随系统」
    colorScheme:
      raw.colorScheme === "light" || raw.colorScheme === "dark" || raw.colorScheme === "system"
        ? raw.colorScheme
        : "system",
    // 服务器地址：白名单外的脏值一律清空，避免手改 localStorage 后 App 打不开
    serverUrl: sanitizeServerUrl(raw.serverUrl) ?? "",
  };
  return merged;
}

/**
 * 浮窗设置的归一化。
 *
 * 桌面小窗的几项要送进原生层（Java），数值一旦越界就会表现为
 * 「窗口透明到看不见」或「背景画错」，所以这里统一夹紧，
 * 不信任 localStorage 里可能被手改过的值。
 */
function normalizeFloating(raw: unknown): FloatingLyricSettings {
  const base: FloatingLyricSettings = {
    ...DEFAULT_FLOATING_SETTINGS,
    ...((raw && typeof raw === "object" ? raw : {}) as Partial<FloatingLyricSettings>),
  };
  // 不透明度：原生端会再夹一次 20~100，这里先对齐，避免两端口径不一致
  const alpha = Number(base.overlayAlpha);
  base.overlayAlpha = Number.isFinite(alpha) ? Math.min(100, Math.max(20, Math.round(alpha))) : 100;
  // 背景底衬只有三档，脏值退回「无底」
  const bg = Number(base.overlayBg);
  base.overlayBg = bg === 1 || bg === 2 ? (bg as 1 | 2) : 0;
  base.overlayLock = base.overlayLock === true;
  base.overlayControls = base.overlayControls === true;
  base.overlayLyric = base.overlayLyric === true;
  return base;
}

function writeRaw(next: PersistedSettings): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = JSON.stringify(next);
    window.localStorage.setItem(STORAGE_KEY, raw);
    return raw;
  } catch {
    return null;
  }
}

export function loadSettings(): PersistedSettings {
  if (typeof window === "undefined") return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      // 全新环境：尝试从旧版悬浮歌词独立 key 迁移一次
      const legacy = readLegacyFloatingSettings();
      if (legacy) {
        const migrated = normalize({ floating: { ...DEFAULT_FLOATING_SETTINGS, ...legacy } });
        writeRaw(migrated);
        return migrated;
      }
      return { ...DEFAULT_SETTINGS };
    }
    return normalize(JSON.parse(raw) as Partial<PersistedSettings>);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(patch: Partial<PersistedSettings>): PersistedSettings {
  const next = normalize({ ...loadSettings(), ...patch });
  writeRaw(next);
  // 云同步（P0 第 3 步）：字段级 patch 入队，联网后推送服务端合并
  getSyncManager().markSettingsDirty(patch as Record<string, unknown>);
  // 通知本页所有订阅者（悬浮窗 / 设置中心 / 歌词舞台）立即同步
  settingsCache = null;
  emitSettingsChange();
  return next;
}

/**
 * 一键恢复默认配置。
 *
 * 语义：**整份重来**而不是「合并」——用户在设置中心攒了一堆改动想回到
 * 出厂状态时，逐项清空既慢又容易漏。这里直接把 DEFAULT_SETTINGS 写回，
 * 浮窗子对象也一并回到默认。
 *
 * 注意不碰 serverUrl：它是「安卓壳连哪台服务器」的救急项，属于环境信息
 * 而不是显示偏好，恢复默认时保留用户填的地址（清掉反而可能让 App 白屏）。
 */
export function resetSettings(): PersistedSettings {
  const next = normalize({
    ...DEFAULT_SETTINGS,
    serverUrl: loadServerUrlOverride(),
  });
  writeRaw(next);
  settingsCache = null;
  emitSettingsChange();
  return next;
}

/* ============================ 订阅机制 ============================ */
/**
 * 用 useSyncExternalStore 实现设置订阅：
 *  - 任何一处 saveSettings 都会让所有消费方同步刷新（设置中心改字体，悬浮窗立刻换装）；
 *  - 支持跨标签页同步；
 *  - 服务端与首帧渲染始终返回默认值，避免水合不一致。
 */

const settingsSubscribers = new Set<() => void>();
let settingsCache: { raw: string | null; value: PersistedSettings } | null = null;

function emitSettingsChange() {
  settingsSubscribers.forEach((fn) => {
    try {
      fn();
    } catch {
      /* 单个订阅者出错不影响其他订阅者 */
    }
  });
}

/** 读取快照：按 localStorage 原始串缓存，保证引用稳定（useSyncExternalStore 的硬性要求） */
function readSettingsSnapshot(): PersistedSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return settingsCache?.value ?? DEFAULT_SETTINGS;
  }
  if (settingsCache && settingsCache.raw === raw) return settingsCache.value;
  const value = loadSettings();
  // 迁移场景下 loadSettings 会补写 localStorage，缓存 key 需以写回后的值为准
  let stored: string | null = raw;
  try {
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    /* 忽略 */
  }
  settingsCache = { raw: stored, value };
  return value;
}

function subscribeSettings(cb: () => void) {
  settingsSubscribers.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY && e.key !== null) return;
    settingsCache = null;
    cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    settingsSubscribers.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * 订阅型设置 Hook
 * 返回 [当前设置, 写入补丁]，写入后所有使用者同步刷新。
 */
export function useSettings(): [PersistedSettings, (patch: Partial<PersistedSettings>) => void] {
  const state = useSyncExternalStore(
    subscribeSettings,
    readSettingsSnapshot,
    () => DEFAULT_SETTINGS
  );

  const patch = useCallback((p: Partial<PersistedSettings>) => {
    saveSettings(p);
  }, []);

  return [state, patch];
}
