"use client";

import { useCallback, useRef, useState } from "react";

/**
 * 进度条拖拽定位 —— 所有播放进度条共用的交互逻辑
 * ------------------------------------------------------------------
 * 为什么抽成 hook（真机复盘 2026-10-31）：
 *   播放器底栏、桌面时间轴、歌词全屏页各写了一份进度条，修一处漏两处。
 *   用户反馈「所有进度条组件拖拽都有问题」，根因就是三份实现不一致：
 *   底栏只有 onClick + onMouseMove，歌词页只有 onClick，都没有拖拽态。
 *
 * 这里把拖拽收口成一个 hook，三处共用同一套语义：
 *   - 按下即进入拖拽态，并立刻把预览值更新到指针位置；
 *   - 移动中只更新预览，不反复下发定位，避免流式音源被拖拽打断；
 *   - 释放时才真正定位一次；
 *   - 取消或丢失指针捕获时安全退出，不留下卡死的拖拽态。
 *
 * 关键实现细节：拖拽态同时存进 ref。pointerdown 里的 setState 要等下一次
 * 渲染才可见，而同一轮指针序列中的 pointermove 处理器仍是旧闭包，若读
 * state 会得到 false 并直接 return —— 那正是「按下就拖」整段移动全部丢失、
 * 进度条看起来完全不响应的原因。
 */
export interface DragSeekOptions {
  /** 总时长（秒）。为 0 或负数时禁用拖拽 */
  duration: number;
  /** 释放时执行的定位回调 */
  onSeek: (seconds: number) => void;
}

export interface DragSeekResult {
  /** 是否正在拖拽 */
  isSeeking: boolean;
  /** 拖拽预览位置（秒）；未拖拽时为 null */
  previewTime: number | null;
  /** 直接设置预览位置，供鼠标悬停提示复用 */
  setPreviewTime: (seconds: number | null) => void;
  /** 绑定到进度条元素的 Pointer Events 处理器 */
  handlers: {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
    onLostPointerCapture: () => void;
  };
}

/** 把指针横坐标换算成播放位置（秒） */
function positionFromPointer(el: HTMLElement, clientX: number, duration: number): number {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0) return 0;
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  return ratio * duration;
}

export function useDragSeek({ duration, onSeek }: DragSeekOptions): DragSeekResult {
  const [isSeeking, setIsSeeking] = useState(false);
  const [previewTime, setPreviewTime] = useState<number | null>(null);
  // 同步镜像：事件处理器必须读到当前拖拽态，不能等渲染
  const seekingRef = useRef(false);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (duration <= 0) return;
      const el = e.currentTarget;
      // 指针捕获让手指滑出进度条范围后依然收到事件；个别 WebView 缺少该 API
      if (typeof el.setPointerCapture === "function") {
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* 捕获失败不影响后续事件，继续走普通冒泡 */
        }
      }
      seekingRef.current = true;
      setIsSeeking(true);
      setPreviewTime(positionFromPointer(el, e.clientX, duration));
    },
    [duration]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!seekingRef.current || duration <= 0) return;
      setPreviewTime(positionFromPointer(e.currentTarget, e.clientX, duration));
    },
    [duration]
  );

  const finish = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!seekingRef.current || duration <= 0) return;
      const next = positionFromPointer(e.currentTarget, e.clientX, duration);
      seekingRef.current = false;
      setIsSeeking(false);
      setPreviewTime(null);
      onSeek(next);
    },
    [duration, onSeek]
  );

  const onLostPointerCapture = useCallback(() => {
    seekingRef.current = false;
    setIsSeeking(false);
  }, []);

  return {
    isSeeking,
    previewTime,
    setPreviewTime,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture,
    },
  };
}
