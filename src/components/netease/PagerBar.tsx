"use client";

/**
 * 分页控制条（共用组件）
 * ------------------------------------------------------------------
 * 由歌单广场 / 歌手广场 / 风格频道里重复了三遍的分页胶囊提取而成，
 * 视觉与交互保持一致：左侧统计文案、右侧「上一页 + 页码胶囊 + 下一页」。
 */

import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { LIMIT } from "@/lib/constants";

export interface PagerBarProps {
  /** 当前页（从 1 开始） */
  page: number;
  /** 总页数（至少为 1） */
  totalPages: number;
  /** 左侧统计文案（已格式化好的整句，中文文案由调用方的常量字典提供） */
  summary: React.ReactNode;
  /** 按钮上的上一页 / 下一页文案 */
  prevLabel: string;
  nextLabel: string;
  onPage: (page: number) => void;
  disabled?: boolean;
  className?: string;
}

/** 计算页码胶囊窗口：始终展示 LIMIT.pagerWindow 个，超出时向当前页居中靠拢 */
export function pagerWindow(page: number, totalPages: number): number[] {
  const size = Math.min(LIMIT.pagerWindow, Math.max(1, totalPages));
  const out: number[] = [];
  for (let i = 0; i < size; i++) {
    let n = i + 1;
    if (totalPages > size) {
      if (page > 3) n = page - 2 + i;
      if (n > totalPages) n = totalPages - (size - 1 - i);
    }
    out.push(n);
  }
  return out;
}

export default function PagerBar({
  page,
  totalPages,
  summary,
  prevLabel,
  nextLabel,
  onPage,
  disabled,
  className,
}: PagerBarProps) {
  const maxPage = Math.max(1, totalPages);
  const go = (p: number) => {
    onPage(Math.min(maxPage, Math.max(1, p)));
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const btn =
    "holo-button flex h-8 items-center gap-1 rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 text-xs font-semibold text-[var(--holo-text-muted)] shadow-2xs hover:bg-[var(--holo-surface-hover)] disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 border-t border-[var(--holo-border)] pt-3 ${className ?? ""}`}
    >
      <span className="text-xs text-[var(--holo-text-subtle)]">{summary}</span>

      <div className="flex items-center gap-1.5">
        <button onClick={() => go(page - 1)} disabled={page <= 1 || disabled} className={btn} aria-label={prevLabel}>
          <ChevronLeft className="h-3.5 w-3.5" />
          <span>{prevLabel}</span>
        </button>

        <div className="hidden items-center gap-1 px-1 sm:flex">
          {pagerWindow(page, maxPage).map((n) => {
            const active = n === page;
            return (
              <button
                key={n}
                onClick={() => go(n)}
                disabled={disabled}
                aria-current={active ? "page" : undefined}
                className={`flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold transition ${
                  active ? "bg-[var(--holo-fill)] text-white shadow-xs" : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)]"
                }`}
              >
                {n}
              </button>
            );
          })}
        </div>

        <button onClick={() => go(page + 1)} disabled={page >= maxPage || disabled} className={btn} aria-label={nextLabel}>
          <span>{nextLabel}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
