"use client";

import { ArrowDown, Loader2 } from "lucide-react";
import { cx } from "@/components/ui";

/**
 * 下拉刷新指示器
 * ------------------------------------------------------------------
 * 固定悬浮在顶栏下方，随笔触位移下移；到达阈值后箭头翻转提示"松开刷新"，
 * 刷新中转成旋转圈。只在 pull>0 或 refreshing 时渲染，静止时零占位。
 */
export default function PullRefreshIndicator({
  pull,
  refreshing,
  threshold = 64,
}: {
  pull: number;
  refreshing: boolean;
  threshold?: number;
}) {
  const visible = pull > 0 || refreshing;
  if (!visible) return null;
  const reached = pull >= threshold;

  return (
    <div
      aria-live="polite"
      className={cx(
        "pointer-events-none fixed left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/20 bg-black/55 px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg backdrop-blur-md transition-transform duration-150",
        refreshing ? "top-[72px]" : ""
      )}
      style={refreshing ? undefined : { top: 72, transform: `translate(-50%, ${Math.min(pull, 90)}px)` }}
    >
      {refreshing ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          刷新中…
        </>
      ) : (
        <>
          <ArrowDown
            className={cx("h-3.5 w-3.5 transition-transform", reached && "rotate-180")}
          />
          {reached ? "松开刷新" : "下拉刷新"}
        </>
      )}
    </div>
  );
}
