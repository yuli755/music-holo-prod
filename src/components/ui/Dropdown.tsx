"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface DropdownOption<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
}

interface DropdownProps<T extends string | number> {
  options: DropdownOption<T>[];
  value: T;
  onChange: (v: T) => void;
  /** 紧凑模式（播放器内） */
  compact?: boolean;
  className?: string;
  title?: string;
  ariaLabel?: string;
  /** 浮层展开方向：播放器贴底需向上，弹窗内需向下 */
  dropUp?: boolean;
}

/**
 * 自定义下拉选择器（替代原生 select，样式完全可控）
 * - 点击展开浮层列表
 * - 点击外部自动收起
 * - 键盘 Esc 关闭
 * - 选中项高亮 + 勾选标记
 */
export default function Dropdown<T extends string | number>({
  options,
  value,
  onChange,
  compact = false,
  className = "",
  title,
  ariaLabel,
  dropUp = true,
}: DropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const h = compact ? "h-7 text-[10px]" : "h-8 text-[11px]";

  return (
    <div ref={ref} className={`relative shrink-0 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={title ?? selected?.label}
        aria-label={ariaLabel ?? title}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`flex w-full items-center justify-between gap-1 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)]/80 px-2 font-medium text-[var(--holo-text-muted)] outline-none transition hover:border-[var(--holo-red)]/40 hover:text-[var(--holo-text-strong)] focus-visible:ring-2 focus-visible:ring-[var(--holo-red)]/25 ${h}`}
      >
        <span className="truncate">{selected?.label ?? "请选择"}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 text-[var(--holo-text-subtle)] transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`animate-fade-in absolute right-0 z-50 max-h-56 min-w-[130px] overflow-y-auto rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] py-1 shadow-[0_10px_34px_rgba(24,28,54,0.16)] ${
            dropUp ? "bottom-full mb-1.5" : "top-full mt-1.5"
          }`}
        >
          {options.map((o) => {
            const active = o.value === value;
            return (
              <button
                key={String(o.value)}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[11px] transition ${
                  active ? "bg-[var(--holo-surface-active)] font-semibold text-[var(--holo-red)]" : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)]"
                }`}
              >
                <Check className={`h-3 w-3 shrink-0 ${active ? "opacity-100" : "opacity-0"}`} />
                <span className="truncate">{o.label}</span>
                {o.hint && <span className="ml-auto shrink-0 text-[9px] text-[var(--holo-text-subtle)]">{o.hint}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
