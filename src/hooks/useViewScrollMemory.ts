"use client";

import { useEffect, useRef } from "react";

/**
 * 视图滚动位置记忆
 * ------------------------------------------------------------------
 * 网易云的手感基线：从列表点进歌手/详情再返回，列表停在原处，而不是
 * 被甩回顶部重找。这里用「导航深度」判断方向：
 *   · 变浅（返回）→ 还原该视图上次的滚动位置；
 *   · 变深或平级（前进）→ 回到顶部，避免新内容从中段开始。
 *
 * 位置记录用 rAF 节流，避免滚动事件每帧写对象；
 * 还原分两个时机（60ms / 320ms）：前者够快不闪烁，后者兜底
 * 异步内容还没撑开高度、一次 scrollTo 被 clamp 的情况。
 */
export function useViewScrollMemory(view: string, depth: number) {
  const positions = useRef<Record<string, number>>({});
  const prev = useRef<{ view: string; depth: number } | null>(null);
  /**
   * 按下瞬间的滚动位置快照。
   *
   * 为什么需要：跳转时页面会同步 scrollTo(0)，滚动事件随即把"0"记进
   * 当前视图 —— 用户明明在 700px 处点进歌手页，返回时却被还原到顶部。
   * pointerdown 早于点击处理器执行，此刻的 scrollY 才是用户真实的离场位置。
   */
  const pressSnapshot = useRef<number | null>(null);

  useEffect(() => {
    const onPress = () => {
      pressSnapshot.current = window.scrollY;
    };
    window.addEventListener("pointerdown", onPress, { capture: true, passive: true });
    return () => window.removeEventListener("pointerdown", onPress, { capture: true } as EventListenerOptions);
  }, []);

  // 持续记录当前视图的滚动位置
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        positions.current[view] = window.scrollY;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [view]);

  // 视图切换：后退还原，前进置顶
  useEffect(() => {
    const prevState = prev.current;
    if (prevState && prevState.view === view) return;

    // 用按下瞬间的快照回填旧视图位置（防止被跳转时的 scrollTo(0) 覆盖）
    if (prevState && pressSnapshot.current !== null) {
      positions.current[prevState.view] = pressSnapshot.current;
    }

    const goingBack = prevState ? depth < prevState.depth : false;
    const target = goingBack ? positions.current[view] ?? 0 : 0;
    prev.current = { view, depth };
    pressSnapshot.current = null;

    const restore = () => window.scrollTo({ top: target, behavior: "auto" });
    const t1 = window.setTimeout(restore, 60);
    // 兜底：若上一次还原因内容高度不足被 clamp 回 0，再试一次；
    // 用户已自行滚动则不再干预。
    const t2 = window.setTimeout(() => {
      if (target > 0 && window.scrollY === 0) restore();
    }, 320);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [view, depth]);
}
