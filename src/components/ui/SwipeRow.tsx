"use client";

import React, { useCallback, useRef, useState } from "react";

/**
 * 可左滑操作的列表行（对标网易云手机端）
 * ------------------------------------------------------------------
 * 为什么需要它：桌面端那一套「hover 才浮出的行内按钮」在触屏上完全不成立，
 * 手机用户没有任何快捷操作入口，只能去点右边小小的 ⋮。
 * 网易云的做法是"左滑出动作条"，这个组件把那套交互抽成可复用的一层。
 *
 * 交互约定：
 *   - 左滑 > 阈值（AREA 宽度的 45%）→ 动作条保持展开，点背景或再滑回去收起
 *   - 松手未过阈值 → 弹回原位（spring-ish 的 cubic-bezier）
 *   - 竖向滚动意图优先：一旦判定为竖向滑动就放弃横向跟进，不影响页面滚动
 *   - 长按 500ms → 触发 onLongPress（统一「更多」面板），手指移动或抬起即取消
 *
 * 实现要点：
 *   - 用一个 pointer events（不区分 mouse/touch），并保留 keyboard 可达性：
 *     行本身是 role=button，Enter/Space 播放；动作条用真正的 button。
 *   - 位移只改 transform，不触发 layout；展开宽度由 CSS 变量 --swipe-w 给出，
 *     父容器不需要知道动作有几个。
 */

export interface SwipeAction {
  key: string;
  label: string;
  icon: React.ReactNode;
  /** 主题色按钮（收藏/移除）还是中性按钮（下一首播放） */
  tone?: "danger" | "accent" | "neutral";
  onTrigger: () => void;
}

interface SwipeRowProps {
  actions: SwipeAction[];
  onOpen?: () => void;
  onLongPress?: () => void;
  /** 无障碍名称（播放按钮用的可读标签） */
  ariaLabel?: string;
  children: React.ReactNode;
  className?: string;
}

/** 判定为横向滑动的最小位移，低于它视为手抖 */
const HORIZONTAL_THRESHOLD = 12;
/** 超过这个值才展开（占动作条总宽的比例，而非屏幕宽度——
 *  用屏幕宽度会让半屏的滑动才开得了动作条，网易云的阈值明显更轻） */
const OPEN_RATIO = 0.38;
/** 最小展开距离：手滑一点点也够，避免"差一两像素就不开"的挫败感 */
const OPEN_MIN_PX = 44;
/** 长按判定时间 */
const LONG_PRESS_MS = 500;

export default function SwipeRow({
  actions,
  onOpen,
  onLongPress,
  ariaLabel,
  children,
  className = "",
}: SwipeRowProps) {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(false);
  /**
   * 手势阶段必须放 state 而不是 ref：渲染期要读它来决定 transition 开不开，
   * ref 的变化不会触发重渲染，会出现「拖动时 transition 判断滞后一帧」的抖动。
   */
  const [dragging, setDragging] = useState(false);
  const startX = useRef(0);
  const startY = useRef(0);
  const decided = useRef<null | "horizontal" | "vertical">(null);
  const longPressTimer = useRef<number | null>(null);
  const longPressFired = useRef(false);
  const areaWidth = useRef(0);

  const areaRef = useCallback((node: HTMLDivElement | null) => {
    if (node) areaWidth.current = node.getBoundingClientRect().width;
  }, []);

  const clearLongPress = useCallback(() => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    startX.current = e.clientX;
    startY.current = e.clientY;
    decided.current = null;
    longPressFired.current = false;
    // 长按只在"没有滑开"的前提下有意义，边滑边计时会在滑动中误触发
    if (onLongPress) {
      clearLongPress();
      longPressTimer.current = window.setTimeout(() => {
        longPressFired.current = true;
        onLongPress();
      }, LONG_PRESS_MS);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const dx = e.clientX - startX.current;
    const dy = e.clientY - startY.current;
    // 先决定手势归属：竖向一旦占优就不再理会横向，页面滚动手感优先
    if (!decided.current) {
      if (Math.abs(dy) > HORIZONTAL_THRESHOLD && Math.abs(dy) > Math.abs(dx)) {
        decided.current = "vertical";
        clearLongPress();
        return;
      }
      if (Math.abs(dx) < HORIZONTAL_THRESHOLD) return;
      decided.current = "horizontal";
      setDragging(true);
      clearLongPress();
    }
    if (decided.current !== "horizontal") return;
    // 只允许向左滑（露出右侧动作条）；向右一律当 0，不给悬念
    const shifted = Math.min(0, dx);
    // 展开态的基准是 -width，未展开基准是 0，手指移动是相对起点叠加
    const base = open ? -areaWidth.current : 0;
    setOffset(Math.max(-areaWidth.current * 1.2, base + shifted));
  };

  const settle = () => {
    clearLongPress();
    setDragging(false);
    if (longPressFired.current) {
      // 长按已交出面板，保持原状不弹不滑
      setOffset(open ? -areaWidth.current : 0);
      return;
    }
    if (decided.current === "horizontal" && areaWidth.current > 0) {
      const actionW = actions.length * 68;
      const threshold = Math.max(OPEN_MIN_PX, Math.min(actionW * OPEN_RATIO, areaWidth.current * 0.35));
      const shouldOpen = Math.abs(offset) >= threshold;
      if (shouldOpen !== open) {
        setOpen(shouldOpen);
        setOffset(shouldOpen ? -areaWidth.current : 0);
        return;
      }
    }
    setOffset(open ? -areaWidth.current : 0);
  };

  const areaWidthVar = { ["--swipe-w" as string]: `${actions.length * 68}px` };
  const closed = !open && offset === 0;

  return (
    <div ref={areaRef} className={`relative overflow-hidden ${className}`}>
      {/* 动作条：贴在右侧，行滑动时被"擦"出来 */}
      <div
        className="absolute inset-y-0 right-0 flex items-stretch"
        style={{ width: "var(--swipe-w)" }}
        aria-hidden={closed}
      >
        {actions.map((a) => (
          <button
            key={a.key}
            type="button"
            onClick={() => {
              setOpen(false);
              setOffset(0);
              a.onTrigger();
            }}
            tabIndex={closed ? -1 : 0}
            className={`flex w-[68px] flex-col items-center justify-center gap-1 text-[10px] font-semibold text-white transition active:brightness-90 ${
              a.tone === "danger"
                ? "bg-[#ff4d4d]"
                : a.tone === "accent"
                  ? "bg-[var(--holo-red)]"
                  : "bg-[#5b6070]"
            }`}
          >
            {a.icon}
            <span>{a.label}</span>
          </button>
        ))}
      </div>

      {/* 行本体：位移只走 transform */}
      <div
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={settle}
        onPointerCancel={settle}
        onClick={() => {
          if (open) {
            setOpen(false);
            setOffset(0);
            return;
          }
          if (longPressFired.current) return;
          onOpen?.();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen?.();
          }
        }}
        className="relative bg-[var(--holo-surface)]"
        style={{
          transform: `translate3d(${offset}px,0,0)`,
          transition: dragging ? "none" : "transform 240ms cubic-bezier(0.22,1,0.36,1)",
        }}
      >
        {children}
      </div>
    </div>
  );
}
