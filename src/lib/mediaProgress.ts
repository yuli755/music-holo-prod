/**
 * 后台播放进度外推
 * ------------------------------------------------------------------
 * 应用切到后台后，WebView 的 JS 定时器会被冻结：页面不再重渲染，
 * 网页也就不会再把播放位置同步给原生。于是原生 MediaSession 里的
 * lastPositionUpdateTime 停在旧值，系统按「起点 + (now - 起点时间) × speed」
 * 外推出来的位置也就不动了 —— 通知栏 / 锁屏的进度条冻结在同一个数值。
 *
 * 真机实测（2026-11-04）：切后台 20 秒内 ExoPlayer 的 progress 事件
 * 持续推送（解码没停、声音没停），而 MediaSession 的 position 4 次采样
 * 完全不变 —— 坏的正是「进度显示」，不是「播放」本身。
 *
 * 解法：原生侧自己按 elapsedRealtime 外推位置并刷新 MediaSession，
 * 不依赖网页推送。纯逻辑放在这里便于单测钉死语义，Android 侧有等价实现
 * （BackgroundAudioService#tickProgress）。
 */

/**
 * 播放位置外推。
 *
 * @param baseMs       基准播放位置（毫秒），来自最近一次已知位置
 * @param elapsedMs    距基准位置经过的时长（毫秒），用 SystemClock.elapsedRealtime 差值
 * @param playing      是否处于播放状态；暂停时位置不前进
 * @param durationMs   歌曲总时长（毫秒）；0 或未知表示不做上限截断
 */
export function projectPosition(
  baseMs: number,
  elapsedMs: number,
  playing: boolean,
  durationMs = 0
): number {
  const base = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : 0;
  if (!playing) return base;
  const elapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  const projected = base + elapsed;
  if (durationMs > 0 && projected > durationMs) return durationMs;
  return projected;
}
