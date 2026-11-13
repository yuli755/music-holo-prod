"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 下拉刷新（触屏）
 * ------------------------------------------------------------------
 * 网易云/QQ 在列表页下拉即刷新榜单或搜索结果。这里只接管触屏：
 *   · 仅在页面滚动到顶部时开始记录，正常浏览不受影响；
 *   · 位移超过 8px 才 preventDefault（否则会误杀列表惯性滚动）；
 *   · 位移带 0.5 阻尼、上限 110px，松手超过 64px 才触发；
 *   · 刷新期间不再响应新的下拉，避免并发请求。
 *
 * 指针设备（桌面鼠标）不启用——桌面上没有"下拉"这个手势。
 */
const MAX_PULL = 110;
const THRESHOLD = 64;
const RESIST = 0.5;

export function usePullToRefresh(
  onRefresh: () => Promise<unknown> | unknown,
  enabled: boolean
) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startY = useRef<number | null>(null);
  const active = useRef(false);
  const pullRef = useRef(0);
  const refreshingRef = useRef(false);
  /** 用 ref 持有最新回调，避免每次 render 重绑监听。
      在 effect 里更新（渲染期写 ref 会触发 react-hooks/refs 规则）。 */
  const refreshRef = useRef(onRefresh);
  useEffect(() => {
    refreshRef.current = onRefresh;
  });

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === "undefined") return;
    if (!window.matchMedia?.("(pointer: coarse)").matches) return;

    const run = async () => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      setRefreshing(true);
      try {
        await refreshRef.current();
      } finally {
        refreshingRef.current = false;
        setRefreshing(false);
      }
    };

    const onStart = (e: TouchEvent) => {
      if (refreshingRef.current) return;
      if (window.scrollY > 0) return;
      startY.current = e.touches[0].clientY;
      active.current = true;
    };

    const onMove = (e: TouchEvent) => {
      if (!active.current || startY.current === null) return;
      if (window.scrollY > 0) {
        active.current = false;
        pullRef.current = 0;
        setPull(0);
        return;
      }
      const dy = e.touches[0].clientY - startY.current;
      if (dy <= 0) {
        pullRef.current = 0;
        setPull(0);
        return;
      }
      if (dy > 8) e.preventDefault();
      const next = Math.min(MAX_PULL, dy * RESIST);
      pullRef.current = next;
      setPull(next);
    };

    const onEnd = () => {
      if (!active.current) return;
      active.current = false;
      startY.current = null;
      const dist = pullRef.current;
      pullRef.current = 0;
      setPull(0);
      if (dist >= THRESHOLD) void run();
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled]);

  return { pull, refreshing };
}
