"use client";

import { useCallback } from "react";
import { flushSync } from "react-dom";

/**
 * View Transition 包装器（开/关全屏歌词页）
 * ------------------------------------------------------------------
 * 作用：把一次 state 变更包进 document.startViewTransition，让浏览器
 * 对带 `view-transition-name` 的配对元素自动做形变补间 —— 播放条的
 * 封面/歌名会「长到」全屏歌词页对应位置，而不是两边同时硬切。
 *
 * 为什么自己包一层而不直接调：
 *   1. 能力检测：Safari / 旧 Chromium 没有这个 API，必须原样执行回调；
 *   2. reduced-motion：用户系统级关闭动效时不该强制过渡；
 *   3. 异常兜底：VT 内部的快照失败不应让「打开歌词页」这件事本身失败，
 *      所以捕获后补一次普通回调执行（用 flag 防止跑两次）。
 *
 * 配对方式（关键约定）：
 *   - 播放条封面  → view-transition-name: holo-cover
 *   - 播放条歌名  → view-transition-name: holo-title
 *   - 歌词页封面  → holo-cover；歌词页歌名 → holo-title
 *   名字必须**全局唯一**：同一时刻同名元素超过一个，整次过渡会被浏览器
 *   直接丢弃（静默失效）。因此歌词页未打开时播放条不参与命名——
 *   这里通过「只在过渡发生的那一帧让两端同时挂名」来规避：播放条在
 *   过渡开始时移除自己的 name（见 PlayerBar 的 isTransitioning 逻辑），
 *   歌词页在挂载时就带 name。
 */
export function useViewTransition() {
  return useCallback((update: () => void) => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const supports =
      typeof document !== "undefined" &&
      typeof document.startViewTransition === "function";

    let ran = false;
    const run = () => {
      if (ran) return;
      ran = true;
      update();
    };

    if (reduced || !supports) {
      run();
      return;
    }

    try {
      document.startViewTransition(() => {
        /*
         * 必须 flushSync：
         * startViewTransition 的回调返回后浏览器立刻抓「新」快照，而 React 的
         * setState 默认是异步批处理的 —— 不 flushSync 的话回调返回时 DOM 还没
         * 更新，新旧两张快照会一模一样，过渡看起来"什么都没发生"。
         * 这是 React 接入 View Transition 的标准写法。
         */
        flushSync(run);
      });
    } catch {
      // 过渡本身失败（快照异常等）：降级为直接切换，功能优先于动效
      run();
    }
  }, []);
}