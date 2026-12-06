"use client";

import React from "react";
import { Check, Palette } from "lucide-react";
import type { HoloThemeId } from "@/lib/settings";

export interface HoloThemeOption {
  id: HoloThemeId;
  name: string;
  description: string;
  primary: string;
  secondary: string;
  glow: string;
  shell: string;
}

export const HOLO_THEMES: HoloThemeOption[] = [
  {
    id: "crimson",
    name: "绯红现场",
    description: "网易云经典红 · 舞台热场",
    primary: "#c20c0c",
    secondary: "#e84b61",
    glow: "#ff6588",
    shell: "#f5f3f7",
  },
  {
    id: "prism",
    name: "深空棱镜",
    description: "星云蓝紫 · 全息空间",
    primary: "#6553d8",
    secondary: "#42bde8",
    glow: "#9a7bff",
    shell: "#f2f3fa",
  },
  {
    id: "aurora",
    name: "极光声场",
    description: "薄荷青绿 · 晨曦氛围",
    primary: "#138b80",
    secondary: "#39c9b8",
    glow: "#58d8d2",
    shell: "#f0f6f4",
  },
];

interface HoloThemeSwitchProps {
  value: HoloThemeId;
  onChange: (theme: HoloThemeId) => void;
}

export default function HoloThemeSwitch({ value, onChange }: HoloThemeSwitchProps) {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)]/85 p-4 shadow-[var(--holo-shadow)] backdrop-blur-xl">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h4 className="flex items-center gap-1.5 text-sm font-bold text-[var(--holo-text-strong)]">
            <Palette className="h-3.5 w-3.5 text-[var(--holo-red)]" />
            全息主题
          </h4>
          <p className="mt-0.5 text-[10px] text-[var(--holo-text-muted)]">本机保存 · 即时切换</p>
        </div>
        <span className="rounded-full bg-[var(--holo-surface-hover)] px-2 py-0.5 text-[9px] font-mono text-[var(--holo-text-subtle)]">3 THEMES</span>
      </div>
      <div className="space-y-2">
        {HOLO_THEMES.map((theme) => {
          const active = value === theme.id;
          return (
            <button
              key={theme.id}
              onClick={() => onChange(theme.id)}
              aria-pressed={active}
              className={`group flex w-full items-center gap-2.5 rounded-xl border p-2 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm focus-visible:ring-2 ${
                active ? "border-[var(--holo-red)]/35 bg-[var(--holo-surface-active)]" : "border-[var(--holo-border)] bg-[var(--holo-surface)]/70 hover:border-[var(--holo-border)]"
              }`}
              style={active ? { boxShadow: `0 0 0 1px ${theme.primary}25, 0 6px 18px ${theme.primary}12` } : undefined}
            >
              <span
                className="relative h-9 w-12 shrink-0 overflow-hidden rounded-lg"
                style={{ background: `linear-gradient(135deg, ${theme.primary}, ${theme.secondary} 58%, ${theme.glow})` }}
              >
                <span className="absolute -right-1 -top-2 h-7 w-7 rounded-full border border-white/60 bg-white/20 blur-[1px]" />
                <span className="absolute bottom-1 left-1 h-1 w-8 rounded-full bg-white/70" />
                {active && <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-white text-[var(--holo-red)]"><Check className="h-2.5 w-2.5" /></span>}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-xs font-semibold ${active ? "text-[var(--holo-text-strong)]" : "text-[var(--holo-text-muted)]"}`}>{theme.name}</span>
                <span className="mt-0.5 block truncate text-[10px] text-[var(--holo-text-subtle)]">{theme.description}</span>
              </span>
              <span className="flex shrink-0 gap-0.5">
                {[theme.primary, theme.secondary, theme.glow].map((color) => <i key={color} className="h-2 w-2 rounded-full" style={{ background: color }} />)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
