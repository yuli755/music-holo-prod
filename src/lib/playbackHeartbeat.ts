/**
 * 播放心跳 —— 后台 / 锁屏播放连续性的本地取证
 * ------------------------------------------------------------------
 * 为什么需要它（真机验收复盘）：
 *   无线调试下执行锁屏（keyevent 26）后，WiFi 省电会立刻切断 ADB 通道，
 *   `dumpsys media_session` 当场读不到任何数据，于是「锁屏后是否还在播」
 *   这件事无法用一条必须保持在线的调试通道去证明。
 *
 *   换个思路：让应用自己在播放推进时留下带墙钟时间与可见性的痕迹。
 *   设备重新连上后回读这串痕迹，就能判断锁屏那段时间播放位置是否仍在
 *   前进 —— 证据来自设备本身，不依赖调试链路存活。
 *
 * 刻意保持零依赖，便于脱离浏览器直接单元测试。
 */

/** 心跳存储键 */
export const PLAYBACK_HEARTBEAT_KEY = "music-holo-playback-heartbeat-v1";

/**
 * 心跳最小写入间隔（毫秒）。
 * 原生 progress 事件约每几百毫秒一次，直接落盘会无谓地频繁触碰 localStorage。
 */
export const HEARTBEAT_MIN_INTERVAL_MS = 2000;

export interface PlaybackHeartbeat {
  /** 歌曲标题，用于确认心跳属于同一首 */
  title: string;
  /** 播放位置（秒，向下取整） */
  positionSec: number;
  /** 写入时的墙钟时间（毫秒） */
  wallClockMs: number;
  /** 写入时页面是否可见：false 即处于后台或锁屏 */
  visible: boolean;
}

let lastHeartbeatAt = 0;

/** 仅供测试复位节流状态 */
export function resetHeartbeatThrottle(): void {
  lastHeartbeatAt = 0;
}

/**
 * 记录一次播放心跳。
 *
 * 只在播放确实推进时调用；标题为空或位置非法都直接忽略，
 * 避免用无效数据冲掉上一次有效心跳。
 */
export function savePlaybackHeartbeat(title: string, positionSec: number): void {
  if (typeof window === "undefined") return;
  if (!title) return;
  if (!Number.isFinite(positionSec) || positionSec < 0) return;

  const now = Date.now();
  if (now - lastHeartbeatAt < HEARTBEAT_MIN_INTERVAL_MS) return;
  lastHeartbeatAt = now;

  try {
    const payload: PlaybackHeartbeat = {
      title,
      positionSec: Math.floor(positionSec),
      wallClockMs: now,
      visible: typeof document === "undefined" ? true : document.visibilityState === "visible",
    };
    window.localStorage.setItem(PLAYBACK_HEARTBEAT_KEY, JSON.stringify(payload));
  } catch {
    /* 忽略配额错误：心跳是诊断信息，丢了不影响播放 */
  }
}

/** 读取最近一次播放心跳；数据缺失或损坏时返回 null */
export function loadPlaybackHeartbeat(): PlaybackHeartbeat | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PLAYBACK_HEARTBEAT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlaybackHeartbeat;
    if (typeof parsed?.title !== "string" || !parsed.title) return null;
    if (typeof parsed?.positionSec !== "number" || !Number.isFinite(parsed.positionSec)) return null;
    if (typeof parsed?.wallClockMs !== "number" || !Number.isFinite(parsed.wallClockMs)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * 距结尾不足这么多秒就视为「已经听完」，下次从头播放。
 * 与 settings.ts 里 savePlaybackProgress 的尾部容差保持一致。
 */
export const RESUME_TAIL_TOLERANCE_SEC = 8;

/**
 * 决定续播从第几秒开始。
 *
 * 为什么优先用心跳而不是 savePlaybackProgress：
 * 进度只在「页面隐藏 / 卸载 / 暂停」时写一次，之后原生自动切换到下一首，
 * 这份进度的标题就与真正在播的曲目对不上了（真机 2026-11-18 复现：
 * 进度记的是「合唱版 105s」，崩溃时实际在播「伴奏 5s」，恢复时直接放弃续播）。
 * 心跳每 2 秒随播放推进刷新，标题与位置都跟着当前曲目走，是更可靠的来源。
 */
export function resolveResumeSeconds(
  trackName: string,
  durationSec: number,
  heartbeat: PlaybackHeartbeat | null,
  savedProgressSec: number
): number {
  if (!trackName) return 0;
  let at = 0;
  if (heartbeat && heartbeat.title === trackName && heartbeat.positionSec > 0) {
    at = heartbeat.positionSec;
  }
  if (at <= 0 && savedProgressSec > 0) at = savedProgressSec;
  if (at <= 0) return 0;
  if (durationSec > 0 && at >= durationSec - RESUME_TAIL_TOLERANCE_SEC) return 0;
  return Math.floor(at);
}

/**
 * 判断两次心跳是否证明「播放在这段时间里持续推进」。
 *
 * 判据：播放位置的增长量与墙钟流逝量相当（允许 tolerance 容差，
 * 覆盖缓冲抖动与心跳节流带来的误差）。位置不前进、或前进远少于
 * 实际流逝时间，都说明播放中断过。
 */
export function heartbeatAdvanced(
  before: PlaybackHeartbeat,
  after: PlaybackHeartbeat,
  toleranceSec = 3
): boolean {
  if (before.title !== after.title) return false;
  const elapsedSec = (after.wallClockMs - before.wallClockMs) / 1000;
  if (elapsedSec <= 0) return false;
  const advancedSec = after.positionSec - before.positionSec;
  if (advancedSec <= 0) return false;
  return advancedSec >= elapsedSec - toleranceSec;
}
