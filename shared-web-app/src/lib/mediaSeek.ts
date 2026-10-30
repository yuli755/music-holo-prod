/**
 * 恢复播放时的 seek 决策
 * ------------------------------------------------------------------
 * 纯函数：输入媒体元素的当前状态，输出「接下来该做什么」。
 * 故意不碰 DOM，这样能脱离浏览器被单元测试覆盖 —— 真机上这类
 * 时序问题极难复现，但它的决策逻辑本身是纯的，完全可以测。
 *
 * 为什么需要它（真机 bug 复盘）：
 *   播放器卡在 133 秒，主音频 currentTime=133 但 buffered=[0,4]。
 *   播放头落在一片没有数据的区域，浏览器只能无限等缓冲，随后
 *   paused 又变回 true。
 *
 *   原实现把恢复 seek 挂在 a.oncanplay 上，然后立刻 a.play()。
 *   三个问题叠在一起：
 *     1. oncanplay 只派发一次 —— seek 到 133 秒后浏览器要重新缓冲，
 *        如果这时流没跟上，没有任何人复查「seek 到底生效没有」。
 *     2. a.play() 在 seek 之前就已 resolve，seek 完成后没人再推一把，
 *        浏览器停在「想要播但没数据」的僵局里。
 *     3. 直接赋值 a.oncanplay 覆盖了 ensureAudio 里那个负责清除
 *        reconnectRef 的处理器，副作用被悄悄抹掉。
 *
 *   所以这里把决策拆出来：先看清缓冲与就绪状态，再决定是
 *   「直接播」「先 seek 再重播」还是「seek 没生效、需要重载兜底」。
 */

/** 认为「位置已到位」的容差（秒）。浏览器 seek 精度有限，1 秒内视为同一处。 */
export const SEEK_TOLERANCE_SEC = 1;

/** 已缓冲区间（秒），每个元素是 [起点, 终点] */
export type BufferedRanges = Array<[number, number]>;

export interface MediaSnapshot {
  /** HTMLMediaElement.readyState（0~4） */
  readyState?: number;
  /** 当前播放位置（秒） */
  currentTime?: number;
  /** 想要恢复到的位置（秒） */
  target?: number;
  /** 已缓冲区间（秒） */
  buffered?: BufferedRanges;
  /** 是否已经发过一次 seek（用于复查 seek 是否真的生效） */
  seekIssued?: boolean;
}

export type ResumeAction =
  | "play"
  | "seek"
  | "seek-then-replay"
  | "wait"
  | "reload";

export interface ResumeDecision {
  action: ResumeAction;
  reason: string;
}

/**
 * 判断目标位置是否已被某个缓冲区间覆盖。
 */
function isBuffered(target: number, buffered: BufferedRanges): boolean {
  if (!Array.isArray(buffered)) return false;
  return buffered.some(([start, end]) => target >= start && target <= end);
}

/**
 * 恢复播放该采取的动作。
 *
 * 返回值是一个可穷举的小枚举，刻意不用布尔组合 ——
 * 调用方一眼就能看出所有分支，也便于测试逐条覆盖。
 */
export function decideResumeAction(snapshot: MediaSnapshot): ResumeDecision {
  const {
    readyState = 0,
    currentTime = 0,
    target = 0,
    buffered = [],
    seekIssued = false,
  } = snapshot || {};

  // 目标无效：不需要恢复，直接播
  if (!(target > 0)) {
    return { action: "play", reason: "no-resume-needed" };
  }

  // 已经在目标位置（含容差）：别再 seek，免得打断正在恢复的流
  if (Math.abs(currentTime - target) <= SEEK_TOLERANCE_SEC) {
    return { action: "play", reason: "already-at-target" };
  }

  // 还没有元数据：seek 会被吃掉，只能等
  if (readyState < 1) {
    return { action: "wait", reason: "no-metadata" };
  }
  // 只有元数据、没有可 seek 的数据
  if (readyState < 2) {
    return { action: "wait", reason: "no-seekable-data" };
  }

  // ★ 本次修复的核心分支 ★
  // 已经发过 seek，但位置仍不在目标上 —— 说明 seek 被吞了，
  // 必须重载再定位，否则就是「卡在原地等一个永远不会来的缓冲」。
  if (seekIssued) {
    return { action: "reload", reason: "seek-ineffective" };
  }

  // 目标已被缓冲覆盖：seek 之后数据现成，直接播即可
  if (isBuffered(target, buffered)) {
    return { action: "seek", reason: "buffered-covers-target" };
  }

  // 目标没被缓冲覆盖：seek 会让浏览器重新拉流，
  // 必须在 seek 完成后再 play 一次，否则会卡在等待态。
  return { action: "seek-then-replay", reason: "target-not-buffered" };
}

/**
 * 把 HTMLMediaElement 的 buffered 转成普通数组（TimeRanges 不是可迭代数组）。
 */
export function readBufferedRanges(ranges: TimeRanges | null | undefined): BufferedRanges {
  if (!ranges || typeof ranges.length !== "number") return [];
  const out: BufferedRanges = [];
  for (let i = 0; i < ranges.length; i++) {
    try {
      out.push([ranges.start(i), ranges.end(i)]);
    } catch {
      /* 区间在遍历时可能失效，跳过即可 */
    }
  }
  return out;
}
