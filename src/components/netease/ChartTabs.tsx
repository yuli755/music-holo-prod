"use client";

import React from "react";
import { RadioTower, TrendingUp } from "lucide-react";
import HoloImage from "./HoloImage";

export interface ChartMetaView {
  id: string;
  name: string;
  cover?: string;
  updateFrequency?: string;
}

interface ChartTabsProps {
  charts: ChartMetaView[];
  activeId: string | null;
  onSelect: (id: string) => void;
  accent?: string;
}

/** 官方排行榜：响应式网格铺满整行，避免卡片过宽留下右侧空白 */
export default function ChartTabs({ charts, activeId, onSelect, accent = "var(--holo-plat-netease, #c20c0c)" }: ChartTabsProps) {
  if (!charts.length) return null;
  const active = charts.find((c) => c.id === activeId);

  return (
    <section className="holo-card overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between border-b border-[var(--holo-border)] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span
            className="flex h-7 w-7 items-center justify-center rounded-lg"
            style={{ background: `color-mix(in srgb, ${accent} 8%, transparent)`, color: accent }}
          >
            <TrendingUp className="h-3.5 w-3.5" />
          </span>
          <div>
            <h2 className="text-[13px] font-bold leading-tight tracking-tight text-[var(--holo-text-strong)]">官方排行榜</h2>
            <p className="text-[10px] leading-tight text-[var(--holo-text-subtle)]">
              {charts.length} 个榜单 · 点击切换
            </p>
          </div>
        </div>
        <span className="hidden items-center gap-1 rounded-full bg-[var(--holo-surface-hover)] px-2 py-0.5 text-[10px] text-[var(--holo-text-subtle)] sm:flex">
          <RadioTower className="h-2.5 w-2.5" style={{ color: accent }} />
          {active?.updateFrequency || "平台实时"}
        </span>
      </div>

      {/* 网格：小屏 2 列，逐步升到 6 列，始终铺满 */}
      <div className="grid grid-cols-2 gap-1.5 p-2.5 sm:grid-cols-3 sm:gap-2 lg:grid-cols-4 xl:grid-cols-6">
        {charts.map((c, index) => {
          const selected = c.id === activeId;
          return (
            <button
              key={c.id}
              onClick={() => onSelect(c.id)}
              aria-pressed={selected}
              className={`group flex items-center gap-1.5 overflow-hidden rounded-lg border px-1.5 py-1.5 text-left transition-all duration-200 ${
                selected
                  ? "border-transparent bg-violet-50 dark:bg-violet-500/15"
                  : "border-[var(--holo-border)] bg-[var(--holo-surface)]/70 hover:border-[var(--holo-border)] hover:bg-[var(--holo-surface)] hover:shadow-sm"
              }`}
              style={selected ? { boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${accent} 30%, transparent)` } : undefined}
            >
              <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-md bg-gradient-to-br from-[#211d38] to-[#696090]">
                {c.cover ? (
                  <HoloImage
                    src={c.cover}
                    alt={c.name}
                    sizes="32px"
                    className={`transition duration-500 ${selected ? "scale-105" : "group-hover:scale-110"}`}
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-[9px] font-black text-white/90">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={`block truncate text-[11px] leading-tight ${
                    selected ? "font-bold" : "font-medium text-[var(--holo-text-muted)]"
                  }`}
                  style={selected ? { color: accent } : undefined}
                >
                  {c.name}
                </span>
                <span className="mt-0.5 block truncate text-[9px] leading-tight text-[var(--holo-text-subtle)]">
                  {c.updateFrequency || "实时"}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
