/**
 * 画中画（PiP）决策逻辑 · 纯函数
 * ==================================================================
 * Android 画中画能力（API 26+）由原生壳承载：进入 PiP 需要原生
 * Activity 调用 enterPictureInPictureMode()，网页无法自行完成。
 * 本模块把「能不能进、要不要进」的判定收敛成纯函数，
 * 由 useNativeBackground 的桥接与 PlayerBar 的按钮共用，
 * 并用单元测试钉住语义（与 mediaSync / mediaProgress 同一套套路）。
 *
 * 设计红线：
 *   1. 判定失败绝不抛错 —— 非原生环境（浏览器 / PWA）一律按「不可用」处理；
 *   2. 已处于 PiP 时重复请求是空操作，避免按钮连点触发系统报错；
 *   3. 暂停时不主动进 PiP（进 PiP 是「边听边做别的事」的场景，暂停无意义）。
 */

/** PiP 最低系统版本：Android 8.0 (API 26) */
export const PIP_MIN_API = 26;

/** 原生平台标识（Capacitor 在 APK 内报告的平台） */
export type NativePlatform = "android" | "ios" | "web" | string;

export type PiPDecisionInput = {
  /** 是否原生壳环境（Capacitor.isNativePlatform() 为真） */
  isNative: boolean;
  /** 当前平台 */
  platform: NativePlatform;
  /** 系统 API 级别（浏览器取 0，原生由桥查询后传入） */
  apiLevel: number;
  /** 是否正在播放 */
  playing: boolean;
  /** 是否已处于画中画 */
  inPiP: boolean;
};

export type PiPDecision = {
  /** 是否允许发起「进入 PiP」 */
  canEnter: boolean;
  /** 按钮是否应渲染（原生 + 系统支持 + 有播放内容时才显示） */
  showButton: boolean;
  /** 拒绝原因（canEnter 为 false 时给出，便于埋点与提示） */
  reason:
    | "not-native"
    | "platform-unsupported"
    | "api-too-low"
    | "not-playing"
    | "already-in-pip"
    | "ok";
};

/**
 * 判定「进入画中画」的可行性。
 *
 * 规则（顺序即优先级，命中即返回）：
 *   - 非原生环境：不渲染按钮、不可进入（浏览器/PWA 无此能力）；
 *   - 平台不支持：仅 Android 支持（iOS 走原生全屏歌词，不做 PiP）；
 *   - API < 26：系统不支持画中画；
 *   - 未在播放：没有播放内容时进 PiP 没有意义；
 *   - 已在 PiP：重复进入是空操作，按钮应给出提示态而非再次请求。
 */
export function decidePiP(input: PiPDecisionInput): PiPDecision {
  if (!input.isNative) return { canEnter: false, showButton: false, reason: "not-native" };
  if (input.platform !== "android") return { canEnter: false, showButton: false, reason: "platform-unsupported" };
  if (input.apiLevel < PIP_MIN_API) return { canEnter: false, showButton: false, reason: "api-too-low" };
  if (!input.playing) return { canEnter: false, showButton: true, reason: "not-playing" };
  if (input.inPiP) return { canEnter: false, showButton: true, reason: "already-in-pip" };
  return { canEnter: true, showButton: true, reason: "ok" };
}

/**
 * 构造进入 PiP 的桥接参数（标题 / 副标题 / 封面）。
 *
 * 与原生 PictureInPictureParams 的字段一一对应：
 *   - title：当前曲目名；
 *   - subtitle：优先当前歌词行，退回歌手；
 *   - artwork：封面直链（原生侧异步下载，失败时用应用图标兜底）。
 *
 * 空标题会让系统 PiP 窗口显示应用名，这是可接受的兜底，不视为错误。
 */
export function buildPiPParams(input: {
  title: string;
  subtitle: string;
  artwork: string;
}): { title: string; subtitle: string; artwork: string } {
  return {
    title: input.title?.trim() || "Music Holo",
    subtitle: (input.subtitle ?? "").trim(),
    artwork: input.artwork?.trim() ?? "",
  };
}
