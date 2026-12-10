"use client";

import React from "react";
import { PLATFORMS, type PlatformId } from "@/lib/platforms";
import { StatusDot } from "@/components/ui";
import type { SearchScope } from "@/hooks/useCatalog";

interface PlatformTabsProps {
  isSearchView: boolean;
  platform: PlatformId;
  searchScope: SearchScope;
  searchCounts: Record<string, number>;
  sourceSupports: (p: PlatformId) => boolean;
  onSelectPlatform: (p: PlatformId) => void;
  onSelectScope: (s: SearchScope) => void;
}

/**
 * 平台子标签栏
 * 置于顶栏同一 sticky 容器内，结构上杜绝与导航互相压盖
 */
export default function PlatformTabs({
  isSearchView,
  platform,
  searchScope,
  searchCounts,
  sourceSupports,
  onSelectPlatform,
  onSelectScope,
}: PlatformTabsProps) {
  const totalCount = Object.values(searchCounts).reduce((sum, n) => sum + n, 0);

  return (
    <div className="border-t border-[var(--holo-border)] bg-[var(--holo-surface-blur)] shadow-[0_5px_20px_rgba(31,35,66,.06)] backdrop-blur-xl">
      <div
        className="mx-auto flex h-10 sm:h-12 max-w-[1180px] items-center gap-0.5 overflow-x-auto px-2 sm:px-5 no-scrollbar"
        role="tablist"
        aria-label="平台目录切换"
      >
        {isSearchView && (
          <button
            role="tab"
            aria-selected={searchScope === "all"}
            onClick={() => onSelectScope("all")}
            className={`relative flex h-10 sm:h-12 shrink-0 items-center gap-1 sm:gap-1.5 rounded-t-lg px-2.5 sm:px-3.5 text-[11px] sm:text-[13px] transition-all duration-200 hover:bg-[var(--holo-surface)]/60 ${
              searchScope === "all" ? "font-bold text-[var(--holo-red)]" : "text-[var(--holo-text-muted)] hover:text-[var(--holo-text-strong)]"
            }`}
          >
            全平台
            <span className="rounded-full bg-[var(--holo-surface-hover)] px-1.5 text-[9px] sm:text-[10px] text-[var(--holo-text-subtle)]">{totalCount}</span>
            {searchScope === "all" && (
              <span className="absolute inset-x-2 sm:inset-x-3 bottom-0 h-[2.5px] sm:h-[3px] rounded-full bg-[var(--holo-red)] shadow-[0_0_10px_currentColor]" />
            )}
          </button>
        )}

        {PLATFORMS.map((p) => {
          const active = isSearchView ? searchScope === p.id : platform === p.id;
          const ok = sourceSupports(p.id);
          return (
            <button
              key={p.id}
              role="tab"
              aria-selected={active}
              onClick={() => (isSearchView ? onSelectScope(p.id) : onSelectPlatform(p.id))}
              className={`relative flex h-10 sm:h-12 shrink-0 items-center gap-1 sm:gap-1.5 rounded-t-lg px-2 sm:px-3.5 text-[11px] sm:text-[13px] transition-all duration-200 hover:bg-[var(--holo-surface)]/60 ${
                active ? "font-bold" : "text-[var(--holo-text-muted)] hover:text-[var(--holo-text-strong)]"
              }`}
              style={active ? { color: p.color } : undefined}
            >
              <span
                className={p.catalog ? "" : "opacity-55"}
                title={p.catalog ? undefined : "暂未接入真实公开目录，仅作音源解析平台"}
              >
                {p.name}
              </span>
              {!p.catalog && (
                <span className="rounded bg-[var(--holo-surface-hover)] px-1 text-[9px] text-[var(--holo-text-subtle)]">仅解析</span>
              )}
              {isSearchView && searchCounts[p.id] !== undefined && (
                <span className="text-[10px] text-[var(--holo-text-subtle)]">{searchCounts[p.id]}</span>
              )}
              <StatusDot ok={ok} title={ok ? "当前音源可解析该平台" : "当前音源不支持该平台"} />
              {active && (
                <span
                  className="absolute inset-x-2 sm:inset-x-3 bottom-0 h-[2.5px] sm:h-[3px] rounded-full shadow-[0_0_10px_currentColor]"
                  style={{ background: p.color }}
                />
              )}
            </button>
          );
        })}

        <span className="ml-auto hidden shrink-0 items-center gap-2 pl-4 text-[10px] text-[var(--holo-text-subtle)] xl:flex">
          <span className="flex items-center gap-1">
            <StatusDot ok /> 可解析
          </span>
          <span className="flex items-center gap-1">
            <StatusDot ok={false} /> 需换源
          </span>
        </span>
      </div>
    </div>
  );
}
