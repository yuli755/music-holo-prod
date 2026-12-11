"use client";

/**
 * 云同步状态徽标（P0 第 3 步）
 * ------------------------------------------------------------------
 * 展示同步四态：已同步 / 同步中 / 离线 / 失败，失败与离线提供手动重试。
 * 聚合口径：任一类别失败 → failed；任一同步中 → syncing；
 * 有离线积压 → offline；否则 synced。
 */

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Loader2, RotateCw, WifiOff } from "lucide-react";
import {
  getSyncManager,
  registerSettingsApplier,
  type SyncCategory,
  type SyncState,
} from "@/lib/sync";
import { saveSettings, type PersistedSettings } from "@/lib/settings";

interface BadgeState {
  label: string;
  icon: typeof Check;
  tone: "ok" | "busy" | "warn" | "err";
}

const TONE_CLASS: Record<BadgeState["tone"], string> = {
  ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  busy: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  warn: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  err: "border-rose-500/40 bg-rose-500/10 text-rose-300",
};

export default function SyncStatusBadge() {
  const [states, setStates] = useState<Record<SyncCategory, SyncState>>({
    settings: "synced",
    bgImages: "synced",
    playRecords: "synced",
  });

  useEffect(() => {
    // 服务端偏好落地：pull 合并后的统一写入口（经 saveSettings，自动触发同步标记）
    registerSettingsApplier((s) => saveSettings(s as Partial<PersistedSettings>));
    const manager = getSyncManager();
    manager.init();
    const unsubscribe = manager.subscribe(setStates);
    return unsubscribe;
  }, []);

  const badge = useMemo<BadgeState>(() => {
    const list = Object.values(states);
    if (list.includes("failed")) {
      return { label: "同步失败，点击重试", icon: AlertTriangle, tone: "err" };
    }
    if (list.includes("syncing")) {
      return { label: "同步中…", icon: Loader2, tone: "busy" };
    }
    if (list.includes("offline")) {
      return { label: "离线待同步", icon: WifiOff, tone: "warn" };
    }
    return { label: "已同步", icon: Check, tone: "ok" };
  }, [states]);

  const Icon = badge.icon;
  const needsRetry = badge.tone === "err" || badge.tone === "warn";

  return (
    <button
      type="button"
      onClick={() => getSyncManager().retry()}
      aria-label={`云同步状态：${badge.label}`}
      title={badge.label}
      className={`fixed bottom-4 right-4 z-50 flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-md transition-colors hover:opacity-80 ${TONE_CLASS[badge.tone]} ${
        needsRetry ? "cursor-pointer" : "cursor-default"
      }`}
    >
      <Icon className={`h-3.5 w-3.5 ${badge.tone === "busy" ? "animate-spin" : ""}`} />
      <span>{badge.label}</span>
      {needsRetry && <RotateCw className="h-3 w-3" />}
    </button>
  );
}
