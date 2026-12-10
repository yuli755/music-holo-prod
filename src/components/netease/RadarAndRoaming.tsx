"use client";

import React from "react";
import { BookOpen, Play, Disc3, Waves } from "lucide-react";
import { useLocalDay, type LocalDay } from "@/hooks/useLocalTime";

export interface RadarCardItem {
  id: string;
  title: string;
  subtitle: string;
  tag: string;
  coverQuery: string;
  gradient: string;
}

const RADAR_CARDS: RadarCardItem[] = [
  {
    id: "personal-radar",
    title: "{{nickname}}的专属雷达",
    subtitle: "基于你的近期收藏与收听偏好，每日 6 点更新专属私人配方",
    tag: "专属定制",
    coverQuery: "周杰伦 李佳薇",
    gradient: "from-[#2b5876] to-[#4e4376]",
  },
  {
    id: "trending-radar",
    title: "今日潮流雷达",
    subtitle: "捕捉全网多平台热度飙升与流行前沿新单曲",
    tag: "全网风向标",
    coverQuery: "热歌 流行",
    gradient: "from-[#ff0844] to-[#ffb199]",
  },
  {
    id: "nostalgia-radar",
    title: "时光慢热雷达",
    subtitle: "重温千禧华语黄金年代与记忆深处的不朽旋律",
    tag: "时代记忆",
    coverQuery: "经典 老歌",
    gradient: "from-[#0ba360] to-[#3cba92]",
  },
  {
    id: "night-roaming",
    title: "深夜微醺漫游",
    subtitle: "适合独处与冥想的氛围纯音与低保真声波空间",
    tag: "深度治愈",
    coverQuery: "纯音乐 治愈",
    gradient: "from-[#141e30] to-[#243b55]",
  },
];

/** 每日博客文案池：按日期种子确定性轮换，每天一篇，刷新不变 */
const DAILY_LOG_POOL: Array<{ quote: string; topic: string; recommendTrackKeyword: string }> = [
  { quote: "“音乐是时间的艺术，也是唯一能在瞬间穿越所有记忆的虫洞。”", topic: "那些写在年少里的执念与释怀，都藏在一首老歌的副歌里", recommendTrackKeyword: "经典 华语 怀旧" },
  { quote: "“Algorithm 给你流行，听觉给你自由。”", topic: "当推荐算法成为默认入口，如何找回「偶遇一首歌」的心动感", recommendTrackKeyword: "冷门 宝藏 独立" },
  { quote: "“凌晨三点的城市，属于戴上耳机的少数人。”", topic: "深夜氛围音为何治愈：从 Lo-Fi 与空间声场说起", recommendTrackKeyword: "纯音乐 治愈 深夜" },
  { quote: "“所谓品味，是你听过的一万首歌沉淀下来的直觉。”", topic: "扩充听歌半径：从熟悉的三种风格跨出第四步", recommendTrackKeyword: "爵士 蓝调 世界音乐" },
  { quote: "“现场录音里的每一点瑕疵，都是那晚真实呼吸的证据。”", topic: "Live 版本为什么总比录音室版本更动人", recommendTrackKeyword: "Live 现场 演唱会" },
  { quote: "“旋律是伞，节奏是心跳，歌词是那把伞外下雨的人。”", topic: "词曲咬合度：好歌为什么让你第一遍就能跟着哼", recommendTrackKeyword: "民谣 歌词 创作" },
  { quote: "“合成器不是机器的冷漠，是把幻想调成了可听见的频率。”", topic: "电子乐简史：从迪斯科舞池到今天的空间声场", recommendTrackKeyword: "电子 Synthwave" },
];

/**
 * 每日博客文案：种子与日期都取自 useLocalDay（水合安全）。
 * 直接 new Date() 会让 SSR（容器 UTC）与浏览器（+08）在跨日窗口内
 * 选到不同的日志/日期 → React #418 水合失败整树降级。
 */
function dailyLog(day: LocalDay) {
  const entry = DAILY_LOG_POOL[day.seed % DAILY_LOG_POOL.length];
  return { ...entry, author: "Music Holo 每日博客 · 今日篇", date: day.label };
}

interface DailyBlogCardProps {
  onPlayRecommend: (query: string) => void;
  /** 窄栏变体：纵向紧凑排版（用于右侧次级栏顶部） */
  compact?: boolean;
}

/** 每日博客：按日轮换的音乐日志卡（独立导出，供右栏顶部使用） */
export function DailyBlogCard({ onPlayRecommend, compact = false }: DailyBlogCardProps) {
  const log = dailyLog(useLocalDay());
  if (compact) {
    return (
      <div className="holo-card overflow-hidden rounded-2xl bg-gradient-to-br from-[#181a27] via-[#242238] to-[#1a1c2b] p-4 text-white shadow-lg">
        <div className="flex items-center gap-1.5">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-400/20 text-amber-300">
            <BookOpen className="h-3 w-3" />
          </span>
          <span className="truncate text-[9px] font-semibold tracking-wider text-amber-300">
            每日博客 · {log.date}
          </span>
        </div>
        <h4 className="mt-2 text-[13px] font-bold leading-snug tracking-tight text-white">{log.topic}</h4>
        <p className="mt-1.5 line-clamp-2 text-[10px] italic leading-relaxed text-white/70">{log.quote}</p>
        <button
          onClick={() => onPlayRecommend(log.recommendTrackKeyword)}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 px-4 py-2 text-[11px] font-bold text-[#0c1829] shadow-md transition hover:scale-[1.03]"
        >
          <Play className="h-3 w-3 fill-current" />
          听今日推荐志
        </button>
      </div>
    );
  }
  return (
    <div className="holo-card overflow-hidden rounded-2xl bg-gradient-to-r from-[#181a27] via-[#242238] to-[#1a1c2b] p-5 text-white shadow-lg">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="max-w-xl">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-400/20 text-amber-300">
              <BookOpen className="h-3.5 w-3.5" />
            </span>
            <span className="text-[11px] font-semibold tracking-wider text-amber-300">
              {log.author} · {log.date}
            </span>
          </div>
          <h4 className="mt-2 text-base font-bold tracking-tight text-white sm:text-lg">{log.topic}</h4>
          <p className="mt-1.5 text-xs italic text-white/70">{log.quote}</p>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <button
            onClick={() => onPlayRecommend(log.recommendTrackKeyword)}
            className="holo-button flex items-center gap-2 rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 px-5 py-2.5 text-xs font-bold text-[#0c1829] shadow-md transition hover:scale-105"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            听今日推荐志
          </button>
        </div>
      </div>
    </div>
  );
}

interface RadarAndRoamingProps {
  onPlayRadar: (query: string) => void;
  onPlayRoaming: () => void;
  isPlaying: boolean;
  /** 用户昵称：用于「XX 的专属雷达」个性化标题 */
  nickname?: string;
  /** 窄栏变体：漫游按钮 + 雷达小卡列表（用于右侧次级栏） */
  compact?: boolean;
  /** 是否随组件渲染每日博客（右栏顶部单独放置时设为 false） */
  showDailyLog?: boolean;
}

export default function RadarAndRoaming({
  onPlayRadar,
  onPlayRoaming,
  isPlaying,
  nickname = "你",
  compact = false,
  showDailyLog = true,
}: RadarAndRoamingProps) {
  if (compact) {
    return (
      <div className="holo-card overflow-hidden rounded-2xl">
        <div className="flex items-center gap-2 border-b border-[var(--holo-border)] px-3.5 py-2.5">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-purple-100 text-purple-600">
            <Waves className="h-3.5 w-3.5" />
          </span>
          <h3 className="text-xs font-bold text-[var(--holo-text-strong)]">专属雷达 · 智能配方</h3>
          <span className="ml-auto text-[9px] text-[var(--holo-text-subtle)]">懂你的喜好</span>
        </div>

        {/* 时光漫游：一键随机播放口味池 */}
        <button
          onClick={onPlayRoaming}
          className="group flex w-full items-center justify-between gap-2 border-b border-[var(--holo-border)] px-3 py-2.5 text-left transition hover:bg-[var(--holo-surface-active)]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--holo-red)]/10 text-[var(--holo-red)]">
              <Disc3 className={`h-4 w-4 ${isPlaying ? "animate-spin [animation-duration:3.5s]" : ""}`} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[11px] font-bold text-[var(--holo-text-strong)]">时光漫游</span>
              <span className="block truncate text-[9px] text-[var(--holo-text-subtle)]">随机播放收藏与热歌池</span>
            </span>
          </span>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--holo-fill)] text-white shadow-sm transition group-hover:scale-110">
            <Play className="h-3 w-3 fill-current" />
          </span>
        </button>

        <div className="space-y-1.5 p-2">
          {RADAR_CARDS.map((card) => (
            <div
              key={card.id}
              onClick={() => onPlayRadar(card.coverQuery)}
              className="group relative flex cursor-pointer items-center justify-between gap-2 overflow-hidden rounded-xl px-3 py-2.5 text-white shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md"
              style={{
                background: `linear-gradient(135deg, ${card.gradient.split(" ")[0].replace("from-[", "").replace("]", "")}, ${card.gradient.split(" ")[1].replace("to-[", "").replace("]", "")})`,
              }}
            >
              <span className="min-w-0">
                <span className="block truncate text-[11px] font-bold tracking-tight text-white group-hover:text-cyan-200">
                  {card.title.replace("{{nickname}}", nickname)}
                </span>
                <span className="block truncate text-[9px] text-white/70">{card.tag} · 点击立即生成</span>
              </span>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/20 shadow-sm transition group-hover:scale-110 group-hover:bg-[var(--holo-surface)] group-hover:text-[var(--holo-text-strong)]">
                <Play className="h-2.5 w-2.5 fill-current" />
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {/* 1. 雷达歌单专区 */}
      <div className="holo-card overflow-hidden rounded-2xl p-4 sm:p-5">
        <div className="mb-3.5 flex items-center justify-between border-b border-[var(--holo-border)] pb-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-100 text-purple-600">
              <Waves className="h-4 w-4" />
            </span>
            <h3 className="text-sm font-bold text-[var(--holo-text-strong)]">专属雷达歌单 · 智能配方</h3>
          </div>
          <span className="text-[11px] text-[var(--holo-text-subtle)]">懂你的音乐喜好</span>
        </div>

        {/* 时光漫游：一键随机播放你的口味池 */}
        <button
          onClick={onPlayRoaming}
          className="group mb-3.5 flex w-full items-center justify-between rounded-xl border border-dashed border-[var(--holo-border)] bg-[var(--holo-surface-sunken)] px-3.5 py-2.5 text-left transition hover:border-[var(--holo-red)]/50 hover:bg-[var(--holo-surface-active)]"
        >
          <span className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--holo-red)]/10 text-[var(--holo-red)]">
              <Disc3 className={`h-4 w-4 ${isPlaying ? "animate-spin [animation-duration:3.5s]" : ""}`} />
            </span>
            <span>
              <span className="block text-xs font-bold text-[var(--holo-text-strong)]">漫游 · 随机播放我的收藏与热歌池</span>
              <span className="block text-[10px] text-[var(--holo-text-subtle)]">不做选择，让音乐自己走进来</span>
            </span>
          </span>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--holo-fill)] text-white shadow-sm transition group-hover:scale-110">
            <Play className="h-3.5 w-3.5 fill-current" />
          </span>
        </button>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {RADAR_CARDS.map((card) => (
            <div
              key={card.id}
              onClick={() => onPlayRadar(card.coverQuery)}
              className="group relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-xl p-4 text-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-lg"
              style={{
                background: `linear-gradient(135deg, ${card.gradient.split(" ")[0].replace("from-[", "").replace("]", "")}, ${card.gradient.split(" ")[1].replace("to-[", "").replace("]", "")})`,
              }}
            >
              <div>
                <span className="rounded-md border border-white/20 bg-white/10 px-2 py-0.5 text-[9px] font-semibold text-white/90">
                  {card.tag}
                </span>
                <h4 className="mt-3 text-sm font-bold tracking-tight text-white group-hover:text-cyan-200">
                  {card.title.replace("{{nickname}}", nickname)}
                </h4>
                <p className="mt-1.5 text-[11px] leading-relaxed text-white/75 line-clamp-2">
                  {card.subtitle}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between">
                <span className="text-[10px] text-white/60">点击立即生成</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 shadow-sm transition group-hover:scale-110 group-hover:bg-[var(--holo-surface)] group-hover:text-[var(--holo-text-strong)]">
                  <Play className="h-3.5 w-3.5 fill-current" />
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 2. 每日博客（宽版；右栏顶部单独放置时由页面控制隐藏） */}
      {showDailyLog && <DailyBlogCard onPlayRecommend={onPlayRadar} />}
    </div>
  );
}
