"use client";

import React, { useState } from "react";
import { ChevronDown } from "lucide-react";

interface CollapsibleSectionProps {
  title: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
  headerClassName?: string;
  children: React.ReactNode;
}

/**
 * 可折叠侧栏区块（网易云式）
 * 点击标题行即可展开/收起内容，保留横向收窄空间
 */
export default function CollapsibleSection({
  title,
  icon,
  badge,
  defaultOpen = true,
  className,
  headerClassName,
  children,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      className={`overflow-hidden rounded-2xl border border-[var(--holo-border)] bg-[var(--holo-surface)]/90 shadow-sm backdrop-blur-xl ${className ?? ""}`}
    >
      <button
        onClick={() => setOpen((v) => !v)}
        className={`flex w-full items-center gap-2.5 px-4 py-3 text-left transition hover:bg-[var(--holo-surface-sunken)] ${
          headerClassName ?? ""
        }`}
        aria-expanded={open}
      >
        {icon}
        <span className="min-w-0 flex-1 text-sm font-bold text-[var(--holo-text-strong)]">{title}</span>
        {badge && <span className="shrink-0">{badge}</span>}
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--holo-text-subtle)] transition-transform duration-300 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      <div
        className="collapse-panel"
        data-open={String(open)}
        style={{ maxHeight: open ? 1200 : 0 }}
      >
        <div className="px-4 pb-4">{children}</div>
      </div>
    </div>
  );
}