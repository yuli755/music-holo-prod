"use client";

import React from "react";
import {
  Calendar,
  HeartHandshake,
  TrendingUp,
  ListMusic,
  Users,
  Radio,
} from "lucide-react";

/**
 * 金刚位快捷导航（发现页）
 * IA 重构后：推荐域动作留在本页（每日推荐/心动模式），
 * 资源域动作跳转到「音乐库」对应锚点（排行榜/歌单/歌手专区/风格频道）。
 */
export type QuickEntryId = "daily" | "heartbeat" | "charts" | "playlists" | "artists" | "style";

interface ChannelQuickNavProps {
  onSelect: (id: QuickEntryId) => void;
  isHeartbeatActive?: boolean;
}

const BUTTONS: Array<{
  id: QuickEntryId;
  label: string;
  sub: string;
  icon: React.ElementType;
  gradient: string;
}> = [
  { id: "daily", label: "每日推荐", sub: "今日精选", icon: Calendar, gradient: "from-[#ff6b6b] to-[#ee5253]" },
  { id: "heartbeat", label: "心动模式", sub: "漫游电台", icon: HeartHandshake, gradient: "from-[#ff7675] to-[#d63031]" },
  { id: "charts", label: "排行榜", sub: "去音乐库", icon: TrendingUp, gradient: "from-[#0984e3] to-[#74b9ff]" },
  { id: "playlists", label: "歌单广场", sub: "潮流收录", icon: ListMusic, gradient: "from-[#6c5ce7] to-[#a29bfe]" },
  { id: "artists", label: "歌手专区", sub: "名家荟萃", icon: Users, gradient: "from-[#fdcb6e] to-[#e17055]" },
  { id: "style", label: "风格频道", sub: "华语·欧美·情歌", icon: Radio, gradient: "from-[#00b894] to-[#55efc4]" },
];

export default function ChannelQuickNav({ onSelect, isHeartbeatActive = false }: ChannelQuickNavProps) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 sm:gap-3">
      {BUTTONS.map((item) => {
        const Icon = item.icon;
        const isHeart = item.id === "heartbeat" && isHeartbeatActive;
        return (
          <button
            key={item.id}
            onClick={() => onSelect(item.id)}
            className={`group relative flex flex-col items-center justify-center rounded-2xl border p-3 text-center transition-all duration-300 hover:-translate-y-1 hover:shadow-lg ${
              isHeart
                ? "border-rose-400 bg-rose-50 shadow-md ring-2 ring-rose-300"
                : "border-[var(--holo-border)] bg-[var(--holo-surface)]/80 hover:border-transparent hover:bg-[var(--holo-surface)]"
            }`}
          >
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-tr ${item.gradient} text-white shadow-md transition-transform duration-300 group-hover:scale-110`}
            >
              <Icon className="h-5 w-5" />
            </span>
            <span className="mt-2 block text-xs font-bold text-[var(--holo-text-strong)]">{item.label}</span>
            <span className="mt-0.5 block text-[10px] text-[var(--holo-text-subtle)]">{item.sub}</span>
          </button>
        );
      })}
    </div>
  );
}
