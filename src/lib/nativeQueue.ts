import type { PlayMode } from "@/lib/platforms";

export interface NativeNextPickInput {
  mode: PlayMode;
  /** 当前曲目在队列中的下标；找不到时为 -1 */
  index: number;
  length: number;
  /** 订单模式播到最后一首时是否启用「相似曲目续播」（由 ended 路径异步抓取） */
  autoContinue: boolean;
  /** 随机源，测试注入；默认 Math.random */
  rand?: () => number;
}

/**
 * 决定是否给原生预置「下一首」，以及具体是哪一首。
 *
 * 后台播放故障（2026-11-17）：曲目结束后由网页的 ended 回调推进队列。
 * 息屏/后台上 WebView 的 JS 一旦被冻结，ended 送到了也没人执行，播放停住。
 * 解法是网页预先把下一首的解析结果交给原生 ExoPlayer，结束事件由原生直接推进。
 *
 * 返回 null 的两种情况：
 *  - 单曲循环：原生用 REPEAT_MODE_ONE 自己循环，不需要预置；
 *  - 订单模式最后一首且开启自动续播：下一首要等相似曲目异步抓取，无法预置。
 */
export function pickNativeNextIndex(input: NativeNextPickInput): number | null {
  const { mode, index, length, autoContinue } = input;
  if (length <= 0) return null;
  if (mode === "single") return null;
  if (index < 0) return 0;

  if (mode === "shuffle" && length > 1) {
    const rand = input.rand ?? Math.random;
    let next = index;
    // 随机源极端情况下可能一直吐出同一首：限定重抽次数后回落顺序下一首
    for (let tries = 0; tries <= length && next === index; tries++) {
      next = Math.min(length - 1, Math.floor(rand() * length));
    }
    if (next === index) next = (index + 1) % length;
    return next;
  }

  if (mode === "order" && index === length - 1 && autoContinue) return null;
  return (index + 1) % length;
}

/**
 * 原生预置深度。
 *
 * 前台有网页实时补货，4 首足够；切到后台后网页随时可能被冻结，
 * 必须在它还能跑的时候尽量多交几首给原生，否则原生播完缓冲就停
 * （2026-11-18 真机：息屏后只播 1~3 首即停）。
 * 每首约 3~4 分钟，10 首覆盖半小时以上的无人值守连播。
 */
export function nativePrefetchDepth(visibility: string | undefined): number {
  return visibility === "hidden" ? 10 : 4;
}

/** 剩余曲目不足目标深度时就补充，不能等冻结后的网页抵达末首再请求。 */
export function needsTailPrefetch(input: NativeNextPickInput, depth = 1): boolean {
  return (
    input.mode === "order" &&
    input.autoContinue &&
    depth > 0 &&
    input.index >= 0 &&
    input.index < input.length &&
    input.length - input.index - 1 < depth
  );
}

/** 按 trackKey（`platform:id`）在队列里找曲目；找不到返回 null。 */
export function findTrackByKey<T extends { platformId: string; id: string }>(
  list: T[],
  key: string
): T | null {
  if (!key) return null;
  return list.find((t) => `${t.platformId}:${t.id}` === key) ?? null;
}

/**
 * 原生预置「接下来若干首」的下标序列（顺序即播放顺序）。
 *
 * 为什么不止预置一首：网页冻结期间原生每播完一首就少一份缓冲，
 * 一次预置多首可以让 ExoPlayer 的播放列表自己走下去，争取更长的
 * 无网页连播时间；网页恢复后按当前曲目重新预置整段。
 *
 * 返回空数组的情况与 {@link pickNativeNextIndex} 一致：
 * 单曲循环（交给 REPEAT_MODE_ONE）、订单末首开启续播（交给相似续播抓取）。
 */
export function pickNativeNextIndices(input: NativeNextPickInput, count: number): number[] {
  const out: number[] = [];
  if (count <= 0 || input.length <= 0) return out;
  if (input.mode === "single") return out;

  const length = input.length;
  let cursor = input.index;
  if (cursor < 0) {
    out.push(0);
    cursor = 0;
  } else if (input.mode === "order" && cursor === length - 1 && input.autoContinue) {
    return out;
  }

  if (input.mode === "shuffle" && length > 1) {
    const rand = input.rand ?? Math.random;
    for (let n = 0; n < count && out.length < length; n++) {
      let next = cursor;
      for (let tries = 0; tries <= length && (next === cursor || next === input.index || out.includes(next)); tries++) {
        next = Math.min(length - 1, Math.floor(rand() * length));
      }
      if (next === cursor || next === input.index || out.includes(next)) {
        // 随机源无法给出新曲目时退化为顺序遍历，保证列表仍能推进
        let fallback = (cursor + 1) % length;
        let guard = 0;
        while ((out.includes(fallback) || fallback === cursor || fallback === input.index) && guard++ <= length) {
          fallback = (fallback + 1) % length;
        }
        if (out.includes(fallback) || fallback === cursor || fallback === input.index) break;
        next = fallback;
      }
      out.push(next);
      cursor = next;
    }
    return out;
  }

  for (let n = 0; n < count; n++) {
    if (length === 1) break;
    cursor += 1;
    if (cursor >= length) {
      if (input.autoContinue) break;
      cursor = 0;
    }
    if (cursor === input.index || out.includes(cursor)) break;
    out.push(cursor);
  }
  return out;
}
