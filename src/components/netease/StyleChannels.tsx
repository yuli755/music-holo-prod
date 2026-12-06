"use client";

import React, { useState } from "react";
import { Radio, Sparkles, Compass, Play } from "lucide-react";
import { RawPlatformTrack } from "@/types/music";

export interface StyleTag {
  id: string;
  name: string;
  query: string;
  gradient: string;
  tagline: string;
}

export const STYLE_CHANNELS: StyleTag[] = [
  { id: "mandarin", name: "华语经典", query: "华语 经典", gradient: "from-[#ff6b6b] to-[#c20c0c]", tagline: "时代金曲 · 回忆漫游" },
  { id: "pop", name: "流行潮流", query: "流行 热门", gradient: "from-[#4facfe] to-[#00f2fe]", tagline: "流行前沿 · 当红热单" },
  { id: "rock", name: "摇滚先锋", query: "摇滚 现场", gradient: "from-[#fa709a] to-[#fee140]", tagline: "热血沸腾 · 现场力量" },
  { id: "folk", name: "民谣故事", query: "民谣 吉他", gradient: "from-[#a8edea] to-[#fed6e3]", tagline: "一把吉他 · 岁月如歌" },
  { id: "electronic", name: "电子律动", query: "电子 EDM", gradient: "from-[#667eea] to-[#764ba2]", tagline: "赛博脉冲 · 迷幻声场" },
  { id: "western", name: "欧美流行", query: "欧美 Billboard", gradient: "from-[#ff0844] to-[#ffb199]", tagline: "国际热单 · 榜单速递" },
  { id: "acg", name: "ACG 二次元", query: "二次元 动漫", gradient: "from-[#f093fb] to-[#f5576c]", tagline: "动漫原声 · 燃向次元" },
  { id: "gufeng", name: "国风古韵", query: "古风 国风", gradient: "from-[#43e97b] to-[#38f9d7]", tagline: "琴瑟和鸣 · 水墨雅韵" },
  { id: "ambient", name: "纯音乐/冥想", query: "纯音乐 治愈", gradient: "from-[#30cfd0] to-[#330867]", tagline: "静心聆听 · 深度专注" },
  { id: "hiphop", name: "说唱先锋", query: "说唱 嘻哈", gradient: "from-[#f12711] to-[#f5af19]", tagline: "真实态度 · 节奏韵律" },
];

interface StyleChannelsProps {
  activeStyleId?: string | null;
  onSelectStyle: (tag: StyleTag) => void;
  /** 窄栏变体：双列紧凑网格（用于右侧次级栏） */
  compact?: boolean;
}

export default function StyleChannels({
  activeStyleId,
  onSelectStyle,
  compact = false,
}: StyleChannelsProps) {
  return (
    <div className="holo-card overflow-hidden rounded-2xl p-4 sm:p-5">
      <div className="mb-3.5 flex items-center justify-between border-b border-[var(--holo-border)] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-100 text-cyan-600">
            <Radio className="h-4 w-4" />
          </span>
          <h3 className="text-sm font-bold text-[var(--holo-text-strong)]">风格频道 · 分类漫游</h3>
        </div>
        <span className="text-[11px] text-[var(--holo-text-subtle)]">点击切换对应风格曲目池</span>
      </div>

      <div className={compact ? "grid grid-cols-2 gap-2" : "grid grid-cols-2 gap-2 sm:grid-cols-5 sm:gap-2.5"}>
        {STYLE_CHANNELS.map((item) => {
          const active = activeStyleId === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectStyle(item)}
              className={`group relative flex flex-col justify-between overflow-hidden rounded-xl p-3 text-left text-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md ${
                active ? "ring-2 ring-cyan-400 scale-[1.02]" : ""
              }`}
              style={{
                background: `linear-gradient(135deg, ${item.gradient.split(" ")[0].replace("from-[", "").replace("]", "")}, ${item.gradient.split(" ")[1].replace("to-[", "").replace("]", "")})`,
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-black tracking-wide drop-shadow-sm">{item.name}</span>
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20 opacity-0 transition group-hover:opacity-100">
                  <Play className="h-3 w-3 fill-current text-white" />
                </span>
              </div>
              <p className="mt-2 text-[10px] text-white/80 line-clamp-1">{item.tagline}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
