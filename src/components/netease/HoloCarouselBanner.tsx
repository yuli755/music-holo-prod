"use client";

import React, { useEffect, useState } from "react";
import { Play, Sparkles, ChevronLeft, ChevronRight, Waves, Radio, Disc3 } from "lucide-react";
import Holo3DVisualizer from "@/components/Holo3DVisualizer";
import HoloErrorBoundary from "@/components/HoloErrorBoundary";
import { RawPlatformTrack } from "@/types/music";

export interface CarouselSlide {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  tag: string;
  accent: string;
  bgGradient: string;
  searchKeyword?: string;
  customTrackName?: string;
}

const DEFAULT_SLIDES: CarouselSlide[] = [
  {
    id: "holographic-space",
    badge: "全息超空间 · 杜比全景声",
    title: "把声音投影成空间声场",
    subtitle: "跨平台音源解析与 WebGL 3D 实时动态声浪渲染",
    tag: "3D 独家沉浸",
    accent: "#42d9ff",
    bgGradient: "radial-gradient(ellipse at 78% 46%, #1a365d 0%, transparent 45%), linear-gradient(118deg, #0a1128 0%, #1c1936 45%, #2a1b40 75%, #0f172a 100%)",
    searchKeyword: "甲乙丙丁",
  },
  {
    id: "original-remaster",
    badge: "网易云 × QQ音乐 · 官方直连",
    title: "李佳薇 · 甲乙丙丁 原声重现",
    subtitle: "保留平台原生曲目 ID，支持 320k 极高音质与 Hi-Res 无损流",
    tag: "热搜冠军",
    accent: "#ff5964",
    bgGradient: "radial-gradient(ellipse at 78% 46%, #c20c0c 0%, transparent 40%), linear-gradient(118deg, #180a0c 0%, #2b1116 45%, #3d121b 75%, #130a0d 100%)",
    searchKeyword: "甲乙丙丁 李佳薇",
  },
  {
    id: "jay-chou-classic",
    badge: "周杰伦 · 经典跨平台聚合",
    title: "晴天 / 以父之名 / 告白气球",
    subtitle: "全网音源多梯队智能路由与毫秒级降级容灾调度",
    tag: "经典永流传",
    accent: "#ffd166",
    bgGradient: "radial-gradient(ellipse at 78% 46%, #d97706 0%, transparent 42%), linear-gradient(118deg, #1c1308 0%, #2e1d09 45%, #3f2208 75%, #18110a 100%)",
    searchKeyword: "周杰伦",
  },
  {
    id: "roaming-radar",
    badge: "私人漫游 · 灵感电台",
    title: "心动模式与雷达歌单",
    subtitle: "基于用户收藏与收听习惯的加权智能推荐系统",
    tag: "猜你喜欢",
    accent: "#06d6a0",
    bgGradient: "radial-gradient(ellipse at 78% 46%, #0d9488 0%, transparent 42%), linear-gradient(118deg, #061a14 0%, #0c2b22 45%, #123d32 75%, #071510 100%)",
    searchKeyword: "起风了",
  },
];

interface HoloCarouselBannerProps {
  isPlaying: boolean;
  onPlayBanner: (searchKeyword?: string) => void;
  onQuickSearch: (kw: string) => void;
}

export default function HoloCarouselBanner({
  isPlaying,
  onPlayBanner,
  onQuickSearch,
}: HoloCarouselBannerProps) {
  const [current, setCurrent] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (isPaused) return;
    const timer = setInterval(() => {
      setCurrent((prev) => (prev + 1) % DEFAULT_SLIDES.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [isPaused]);

  const slide = DEFAULT_SLIDES[current];

  return (
    <div
      className="group relative isolate min-h-[260px] overflow-hidden rounded-[26px] text-white shadow-[0_24px_64px_rgba(20,24,50,0.25)] transition-all duration-700 sm:min-h-[280px]"
      style={{ background: slide.bgGradient }}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* 全息网格背景 */}
      <div className="pointer-events-none absolute inset-0 opacity-40 [background-image:linear-gradient(rgba(255,255,255,.04)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.04)_1px,transparent_1px)] [background-size:32px_32px] [mask-image:linear-gradient(90deg,black,transparent_88%)]" />

      {/* 动态 3D 全息球体（装饰性：崩了静默消失，不连坐首页） */}
      <div className="pointer-events-none absolute -right-2 top-1/2 h-[320px] w-[320px] -translate-y-1/2 opacity-90 sm:right-6 sm:h-[370px] sm:w-[370px] lg:right-10 lg:h-[400px] lg:w-[400px]">
        <HoloErrorBoundary label="轮播全息球" decorative>
          <Holo3DVisualizer isPlaying={isPlaying} intensity={1.15} mode="sphere" />
        </HoloErrorBoundary>
      </div>

      {/* 左侧内容区 */}
      <div className="relative z-10 flex min-h-[260px] flex-col justify-between p-6 sm:min-h-[280px] sm:p-8 lg:p-9">
        <div className="max-w-[68%] sm:max-w-[60%] lg:max-w-[58%]">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-semibold text-white/95 backdrop-blur"
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: slide.accent, boxShadow: `0 0 10px ${slide.accent}` }} />
              {slide.badge}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-[10px] text-white/70">
              {slide.tag}
            </span>
          </div>

          <h2 className="mt-4 text-2xl font-black leading-tight tracking-tight sm:text-3xl lg:text-4xl">
            {slide.title}
          </h2>
          <p className="mt-2.5 max-w-[460px] text-xs leading-relaxed text-white/70 sm:text-sm">
            {slide.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => onPlayBanner(slide.searchKeyword)}
              className="holo-button flex items-center gap-2 rounded-full bg-[var(--holo-surface)] px-5 py-2.5 text-xs font-bold text-[var(--holo-text-strong)] dark:bg-white shadow-[0_8px_24px_rgba(0,0,0,.2)] transition hover:scale-105 active:scale-95 sm:px-6 sm:text-sm"
              style={{ color: slide.accent === "#42d9ff" ? "#0369a1" : "#991b1b" }}
            >
              <Play className="h-4 w-4 fill-current" />
              立即播放
            </button>
            {slide.searchKeyword && (
              <button
                onClick={() => onQuickSearch(slide.searchKeyword!)}
                className="rounded-full border border-white/30 bg-white/10 px-4 py-2 text-xs font-medium text-white transition hover:bg-white/20"
              >
                搜索同类曲目
              </button>
            )}
          </div>

          {/* 轮播指示点 */}
          <div className="flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1 backdrop-blur-sm">
            {DEFAULT_SLIDES.map((s, idx) => (
              <button
                key={s.id}
                onClick={() => setCurrent(idx)}
                className={`h-2 rounded-full transition-all duration-300 ${
                  idx === current ? "w-6 bg-[var(--holo-surface)]" : "w-2 bg-white/40 hover:bg-white/70"
                }`}
                title={s.title}
                aria-label={`跳转到第 ${idx + 1} 张轮播`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* 左右切页按钮 (Hover 显示) */}
      <button
        onClick={() => setCurrent((prev) => (prev - 1 + DEFAULT_SLIDES.length) % DEFAULT_SLIDES.length)}
        className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/30 p-2 text-white/70 opacity-0 transition group-hover:opacity-100 hover:bg-black/60 hover:text-white"
        aria-label="上一张轮播"
      >
        <ChevronLeft className="h-5 w-5" />
      </button>
      <button
        onClick={() => setCurrent((prev) => (prev + 1) % DEFAULT_SLIDES.length)}
        className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/30 p-2 text-white/70 opacity-0 transition group-hover:opacity-100 hover:bg-black/60 hover:text-white"
        aria-label="下一张轮播"
      >
        <ChevronRight className="h-5 w-5" />
      </button>
    </div>
  );
}
