"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Repeat1,
  Shuffle,
  Volume2,
  Volume1,
  VolumeX,
  ListMusic,
  Heart,
  Loader2,
  AlertTriangle,
  Disc3,
  Maximize2,
  Moon,
  SlidersHorizontal,
  Gauge,
  Check,
  HeartPulse,
  Subtitles,
  MoreHorizontal,
} from "lucide-react";
import type { MusicInfo, RawPlatformTrack } from "@/types/music";
import { formatTime } from "@/lib/lrcParser";
import type { PlayMode, QualityKey } from "@/lib/platforms";
import { QUALITY_OPTIONS } from "@/lib/platforms";
import HoloImage from "./HoloImage";
import TrackActionSheet from "./TrackActionSheet";
import QualitySourceSheet from "./QualitySourceSheet";

const SPEED_OPTIONS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];

interface PlayerBarProps {
  track: MusicInfo | null;
  isPlaying: boolean;
  isResolving: boolean;
  recoveryState?: "idle" | "recovering" | "failed";
  error: string | null;
  sourceName: string;
  currentTime: number;
  duration: number;
  volume: number;
  playbackRate: number;
  playMode: PlayMode;
  quality: QualityKey;
  queueCount: number;
  isFav: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (t: number) => void;
  onVolume: (v: number) => void;
  onCycleMode: () => void;
  onQuality: (q: QualityKey) => void;
  onPlaybackRate: (r: number) => void;
  onToggleQueue: () => void;
  onOpenStage: () => void;
  onOpenScript?: () => void;
  onToggleFav: () => void;
  onShowError: () => void;
  onArtistClick?: (name: string) => void;
  verified?: boolean;
  /** 实际解析到的音质（可能与请求音质不同：降级/升档） */
  actualQuality?: string | null;
  /** 解析引擎（lx/native/public-direct/cross-platform） */
  engine?: string | null;
  /** 跨平台换源提示 */
  substitute?: string | null;
  sleepMinutes: number;
  onSleepMinutes: (n: number) => void;
  /**
   * 跨应用悬浮歌词（安卓 App 专属，对标网易云的「桌面歌词」）。
   * 只有 App 壳内才把 isNative 置为 true，浏览器里这个按钮不渲染。
   */
  isNative?: boolean;
  /** 系统级悬浮窗开关当前是否打开 */
  overlayLyricOn?: boolean;
  /** 点一下直接开/关：开的时候若没有权限，会立刻拉系统授权页 */
  onToggleOverlayLyric?: () => void;
  /** 将当前曲目追加到播放队列（歌曲操作面板用） */
  onAddToQueue?: () => void;
  /** 用指定平台候选曲目换源播放（音质与音源面板用） */
  onPlayTrack?: (t: RawPlatformTrack) => void;
}

const MODE_LABEL: Record<PlayMode, string> = {
  order: "顺序播放",
  single: "单曲循环",
  shuffle: "随机播放",
  heartbeat: "心动模式（智能偏好漫游）",
};

export default function PlayerBar(props: PlayerBarProps) {
  const {
    track,
    isPlaying,
    isResolving,
    recoveryState = "idle",
    error,
    sourceName,
    currentTime,
    duration,
    volume,
    playbackRate,
    playMode,
    quality,
    queueCount,
    isFav,
  } = props;

  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [speedOpen, setSpeedOpen] = useState(false);
  /** 歌曲操作面板（对标网易云「更多菜单」/ QQ 歌曲面板） */
  const [trackMenuOpen, setTrackMenuOpen] = useState(false);
  /** 音质与音源切换面板（QQ 音质阶梯 + 聚合器跨平台换源） */
  const [qualitySheetOpen, setQualitySheetOpen] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const qualityRef = useRef<HTMLDivElement>(null);
  const speedRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!qualityOpen && !speedOpen && !timerOpen) return;
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (qualityOpen && qualityRef.current && !qualityRef.current.contains(target)) setQualityOpen(false);
      if (speedOpen && speedRef.current && !speedRef.current.contains(target)) setSpeedOpen(false);
      if (timerOpen && timerRef.current && !timerRef.current.contains(target)) setTimerOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setQualityOpen(false);
        setSpeedOpen(false);
        setTimerOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [qualityOpen, speedOpen, timerOpen]);

  const ModeIcon =
    playMode === "single"
      ? Repeat1
      : playMode === "shuffle"
      ? Shuffle
      : playMode === "heartbeat"
      ? HeartPulse
      : Repeat;
  const VolIcon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  const [isSeeking, setIsSeeking] = useState(false);
  /**
   * 拖拽态同时存进 ref。
   *
   * 真机 bug（2026-10-31）：pointermove 原先读 state 里的 isSeeking，
   * 而 pointerdown 的 setIsSeeking(true) 要等下一次渲染才可见 ——
   * 同一轮指针序列里的 pointermove 处理器仍是旧闭包，读到 false 后
   * 直接 return，于是「按下就拖」整段移动全部丢失，进度条看起来
   * 完全不响应拖拽。ref 同步写入，事件处理器总能读到当前值。
   */
  const seekingRef = useRef(false);
  const seekFromPoint = (el: HTMLDivElement, clientX: number) => {
    if (duration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  };
  const beginProgressSeek = (e: React.PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    // 指针捕获让手指滑出进度条范围后依然收到事件；个别 WebView 没有该 API
    if (typeof e.currentTarget.setPointerCapture === "function") {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* 捕获失败不影响后续事件，继续走普通冒泡 */
      }
    }
    seekingRef.current = true;
    setIsSeeking(true);
    setHoverTime(seekFromPoint(e.currentTarget, e.clientX));
  };
  const updateProgressSeek = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!seekingRef.current || duration <= 0) return;
    setHoverTime(seekFromPoint(e.currentTarget, e.clientX));
  };
  const finishProgressSeek = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!seekingRef.current || duration <= 0) return;
    const next = seekFromPoint(e.currentTarget, e.clientX);
    seekingRef.current = false;
    setIsSeeking(false);
    setHoverTime(null);
    props.onSeek(next);
  };
  const cancelProgressSeek = () => {
    seekingRef.current = false;
    setIsSeeking(false);
  };

  /**
   * 进度条显示值：拖拽时跟手指走，否则跟播放位置。
   *
   * 两条进度条（移动端顶部薄条 / 桌面端时间轴）必须共用这一个值，
   * 否则会出现上次的 bug：只给桌面条接了拖拽预览，移动端那条
   * 仍直接读 currentTime，于是手机上拖拽既不动指示也不动填充。
   */
  const displayTime = isSeeking && hoverTime !== null ? hoverTime : currentTime;
  const pct = duration > 0 ? Math.min(100, Math.max(0, (displayTime / duration) * 100)) : 0;

  const handleProgressMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setHoverTime(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * duration);
  };

  return (
    <>
    <footer
      /* 手机：让位给底部导航（含 iOS 安全区）；桌面：贴底 */
      className="fixed inset-x-0 z-40 border-t border-white/75 bg-[rgba(250,251,255,0.95)] text-[#242638] shadow-[0_-14px_42px_rgba(28,33,66,0.14)] backdrop-blur-2xl bottom-[var(--holo-mobile-nav-h,3.5rem)] sm:bottom-0"
    >
      {/* 薄型全息进度条 */}
      <div
        onPointerDown={beginProgressSeek}
        onPointerMove={updateProgressSeek}
        onPointerUp={finishProgressSeek}
        onPointerCancel={finishProgressSeek}
        onLostPointerCapture={cancelProgressSeek}
        onMouseMove={!isSeeking ? handleProgressMove : undefined}
        onMouseLeave={() => !isSeeking && setHoverTime(null)}
        className="group relative h-3 cursor-pointer touch-none select-none bg-[#e4e6ef] transition-[height] duration-200 hover:h-3.5"
        role="slider"
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={Math.floor(duration)}
        aria-valuenow={Math.floor(displayTime)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") props.onSeek(Math.min(duration, currentTime + 5));
          if (e.key === "ArrowLeft") props.onSeek(Math.max(0, currentTime - 5));
        }}
      >
        <div
          className="relative h-full rounded-r-full bg-gradient-to-r from-[#c20c0c] via-[#ed4861] to-[#9e6cff] transition-[width] duration-200"
          style={{ width: `${pct}%` }}
        >
          <span className="absolute -right-1 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-white bg-[#d92c48] opacity-0 shadow-[0_0_12px_rgba(217,44,72,.65)] transition group-hover:opacity-100" />
        </div>
        {hoverTime !== null && (
          <span
            className="pointer-events-none absolute -top-8 -translate-x-1/2 rounded-md bg-[#191b2a] px-2 py-1 text-[10px] font-mono text-white shadow"
            style={{ left: `${(hoverTime / duration) * 100}%` }}
          >
            {formatTime(hoverTime)}
          </span>
        )}
      </div>

      {/* 主控制区：桌面端三列分布，移动端自适应紧凑。
          手机端额外留 safe-area 底部内边距：内容整体上移，手势条不压播放键 */}
      <div className="mx-auto flex h-[68px] max-w-[1440px] items-center justify-between gap-2 px-3 pb-[env(safe-area-inset-bottom,0px)] sm:h-[80px] sm:gap-4 sm:px-5 sm:pb-0">
        {/* 左：封面与元信息 */}
        <div className="flex min-w-0 flex-1 sm:flex-[2] items-center gap-2.5 sm:gap-3">
          <button
            onClick={props.onOpenStage}
            className="group relative h-11 w-11 sm:h-14 sm:w-14 shrink-0 overflow-hidden rounded-xl bg-[#e7e9f0] shadow-sm ring-1 ring-black/5"
            title={track ? `展开《${track.name}》全屏歌词` : "展开全屏歌词"}
            aria-label="展开全屏歌词"
          >
            {track ? (
              <HoloImage
                key={`${track.platform}:${track.id}`}
                src={track.picUrl}
                alt={track.name}
                sizes="56px"
                priority
                className={`transition duration-500 group-hover:scale-110 ${isPlaying ? "scale-[1.02]" : ""}`}
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#252942] to-[#4d3b74] text-white/55">
                <Disc3 className="h-5 w-5" />
              </span>
            )}
            <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
              <Maximize2 className="h-4 w-4 text-white" />
            </span>
            {isPlaying && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-cyan-300 to-violet-400" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[13px] font-bold tracking-tight text-[#25263a]">
                {track?.name ?? "未在播放"}
              </span>
              {track && (
                <span className="hidden shrink-0 rounded border border-[#dfe1ea] bg-white/70 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#81859b] sm:inline">
                  {track.platform}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-[#8b8ea1]">
              {track && props.onArtistClick ? (
                <button
                  onClick={() => props.onArtistClick?.(track.artist.split(" / ")[0])}
                  className="truncate transition-colors hover:text-[#c20c0c] hover:underline"
                  title="打开歌手主页"
                >
                  {track.artist}
                </button>
              ) : (
                <span className="truncate">{track?.artist ?? "从榜单或搜索结果选择歌曲"}</span>
              )}
              {/* 专辑名：宽屏才有空间，窄屏直接隐藏，避免把行撑爆 */}
              {track?.album && (
                <span className="hidden min-w-0 truncate lg:inline" title={`专辑：${track.album}`}>
                  · {track.album}
                </span>
              )}
              {track && props.verified && (
                <span
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-medium text-emerald-700"
                  title="官方身份校验通过"
                >
                  <span className="h-1 w-1 rounded-full bg-emerald-500" />
                  <Check className="h-2.5 w-2.5" />
                </span>
              )}
              {error && (
                <button
                  onClick={props.onShowError}
                  title={error}
                  className="inline-flex shrink-0 items-center rounded-full bg-rose-50 p-0.5 text-rose-600 ring-1 ring-rose-100 sm:hidden"
                  aria-label="查看解析失败详情"
                >
                  <AlertTriangle className="h-2.5 w-2.5" />
                </button>
              )}
            </div>

            {/* 桌面端第三行：音源 / 音质 / 换源 / 失败详情 */}
            <div className="mt-1 hidden items-center gap-1.5 sm:flex">
              <span className="truncate text-[9px] text-[#aaadbb]">{sourceName}</span>
              {recoveryState === "recovering" && (
                <span data-testid="source-recovery-indicator" role="status" aria-live="polite" className="inline-flex shrink-0 items-center rounded bg-amber-50 px-1 py-px text-[9px] font-medium text-amber-700">正在切换音源…</span>
              )}
              {track && props.actualQuality && (
                <span
                  className="inline-flex shrink-0 items-center rounded bg-[#eef0f7] px-1 py-px text-[9px] font-bold uppercase tracking-wide text-[#5b5f76]"
                  title={`实际播放音质：${props.actualQuality}${props.engine ? `（引擎：${props.engine}）` : ""}`}
                >
                  {props.actualQuality}
                </span>
              )}
              {props.substitute && (
                <span
                  className="inline-flex shrink-0 items-center truncate rounded bg-amber-50 px-1 py-px text-[9px] font-medium text-amber-700 ring-1 ring-amber-100"
                  title={`本平台无资源，已自动换源播放：${props.substitute}`}
                >
                  换源 {props.substitute}
                </span>
              )}
              {error && (
                <button
                  onClick={props.onShowError}
                  title={error}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-1.5 py-0.5 text-[9px] font-medium text-rose-600 ring-1 ring-rose-100 transition hover:bg-rose-100"
                >
                  <AlertTriangle className="h-2.5 w-2.5" />
                  详情
                </button>
              )}
            </div>
          </div>

          <button
            onClick={props.onToggleFav}
            disabled={!track}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-rose-50 active:scale-95 ${
              isFav ? "text-[#d92c48]" : "text-[#afb2c0] hover:text-[#d92c48]"
            } disabled:opacity-30`}
            title={isFav ? "取消收藏" : "收藏到我的音乐"}
            aria-label={isFav ? "取消收藏" : "收藏"}
             data-testid="favorite-toggle"
          >
            {/* 收藏图标放大：它是播放条里唯一的"个人动作"，视觉权重应高于切换类按钮 */}
            <Heart className={`h-[18px] w-[18px] sm:h-5 sm:w-5 ${isFav ? "fill-current" : ""}`} />
          </button>

          {/* 歌曲操作面板（对标网易云更多菜单 / QQ 歌曲面板：快捷图标 + 列表行） */}
          <button
            onClick={() => {
              setQualityOpen(false);
              setSpeedOpen(false);
              setTrackMenuOpen(true);
            }}
            disabled={!track}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#afb2c0] transition hover:bg-[#f0f0f5] hover:text-[#26283a] active:scale-95 disabled:opacity-30"
            title="歌曲操作（收藏 / 分享 / 音质与音源）"
            aria-label="歌曲操作面板"
            data-testid="track-actions-toggle"
            aria-expanded={trackMenuOpen}
          >
            <MoreHorizontal className="h-[18px] w-[18px] sm:h-5 sm:w-5" />
          </button>
        </div>

        {/* 中：播放控制 + 进度读数 */}
        <div className="flex shrink-0 flex-col items-center justify-center gap-0.5 sm:min-w-0 sm:flex-[3] sm:gap-1">
          <div className="flex items-center gap-1.5 sm:gap-3">
            <button
              onClick={props.onCycleMode}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
                playMode === "heartbeat"
                  ? "bg-rose-50 text-rose-500 shadow-2xs animate-pulse"
                  : "text-[#9296a9] hover:bg-[#f0eff8] hover:text-[#7050cb]"
              }`}
              title={MODE_LABEL[playMode]}
              aria-label={MODE_LABEL[playMode]}
            >
              <ModeIcon className="h-4 w-4" />
            </button>
            <button
              onClick={props.onPrev}
              disabled={!track}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#55596c] transition hover:bg-[#f1f1f6] hover:text-[#c20c0c] active:scale-95 disabled:opacity-40 sm:h-9 sm:w-9"
              title="上一首"
              aria-label="上一首"
            >
              <SkipBack className="h-4 w-4 sm:h-5 sm:w-5 fill-current" />
            </button>
            <button
              onClick={props.onTogglePlay}
              disabled={!track || isResolving}
              className="holo-button holo-primary-button relative flex h-11 w-11 items-center justify-center rounded-full text-white shadow-[0_5px_16px_rgba(45,35,90,.24)] ring-1 ring-white/65 transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 sm:h-11 sm:w-11"
              aria-label={isResolving ? "正在解析" : isPlaying ? "暂停" : "播放"}
            >
              {isResolving ? (
                <Loader2 className="h-4 w-4 sm:h-5 sm:w-5 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4 sm:h-5 sm:w-5 fill-current" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 sm:h-5 sm:w-5 fill-current" />
              )}
            </button>
            <button
              onClick={props.onNext}
              disabled={!track}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#55596c] transition hover:bg-[#f1f1f6] hover:text-[#c20c0c] active:scale-95 disabled:opacity-40 sm:h-9 sm:w-9"
              title="下一首"
              aria-label="下一首"
            >
              <SkipForward className="h-4 w-4 sm:h-5 sm:w-5 fill-current" />
            </button>
          </div>

          {/* 移动端时间读数：居中放置在播放控制正下方，清晰舒适 */}
          <div className="flex sm:hidden items-center justify-center font-mono text-[9.5px] tabular-nums text-[#8d91a3]">
            <span className="font-semibold text-[#5a5e73]">{formatTime(currentTime)}</span>
            <span className="mx-1 text-[#c2c5d4]">/</span>
            <span>{formatTime(duration)}</span>
          </div>

          {/* 桌面端完整时间轴与进度条 */}
          <div className="hidden sm:flex w-full items-center gap-2 text-[11px] text-[#9295a5]">
            <span className="w-10 shrink-0 text-right font-mono tabular-nums">{formatTime(currentTime)}</span>
            <div
              onPointerDown={beginProgressSeek}
              onPointerMove={updateProgressSeek}
              onPointerUp={finishProgressSeek}
              onPointerCancel={finishProgressSeek}
              onLostPointerCapture={cancelProgressSeek}
              onMouseMove={!isSeeking ? handleProgressMove : undefined}
              onMouseLeave={() => !isSeeking && setHoverTime(null)}
              className="group relative h-3 flex-1 cursor-pointer touch-none select-none rounded-full bg-[#e1e3ec] transition-all hover:h-3.5"
              role="slider"
              aria-label="播放进度"
              aria-valuemin={0}
              aria-valuemax={Math.floor(duration)}
              aria-valuenow={Math.floor(displayTime)}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") props.onSeek(Math.min(duration, currentTime + 5));
                if (e.key === "ArrowLeft") props.onSeek(Math.max(0, currentTime - 5));
              }}
            >
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#cb203c] via-[#ed526b] to-[#9872ff] transition-[width] duration-200"
                style={{ width: `${pct}%` }}
              />
              <span
                className="absolute left-0 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-white opacity-0 shadow transition group-hover:opacity-100"
                style={{ left: `calc(${pct}% - 4px)` }}
              />
              {hoverTime !== null && (
                <span
                  className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md bg-[#191b2a] px-2 py-0.5 text-[10px] font-mono text-white shadow"
                  style={{ left: `${(hoverTime / duration) * 100}%` }}
                >
                  {formatTime(hoverTime)}
                </span>
              )}
            </div>
            <span className="w-10 shrink-0 font-mono tabular-nums">{formatTime(duration)}</span>
          </div>
        </div>

        {/* 右：音频参数 / 音量 / 播放队列（歌词与舞台入口已收进设置中心） */}
        <div className="flex shrink-0 items-center justify-end gap-1 sm:min-w-0 sm:flex-[2] sm:gap-2">
          {/* 1. 音频控制组（音质、倍速、定时关闭：小屏收起，交给设置中心） */}
          <div className="hidden md:flex items-center gap-0.5 rounded-full border border-[#e8eaf2] bg-white/75 p-0.5 shadow-2xs">
            {/* 音质选择 */}
            <div ref={qualityRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setQualityOpen((v) => !v);
                  setSpeedOpen(false);
                  setTimerOpen(false);
                }}
                className={`flex h-7 items-center gap-1 rounded-full px-2 text-xs font-semibold transition ${
                  qualityOpen ? "bg-[#fdf0f0] text-[#c20c0c]" : "text-[#6b6f82] hover:bg-[#f2f3f7] hover:text-[#26283a]"
                }`}
                title={`音质选择 (当前: ${QUALITY_OPTIONS.find((o) => o.value === quality)?.label ?? quality})`}
                aria-label="音质选择"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="font-mono text-[10px] tracking-tight">
                  {quality === "128k" ? "标准" : quality === "320k" ? "HQ" : quality === "flac" ? "SQ" : quality.toUpperCase()}
                </span>
              </button>

              {qualityOpen && (
                <div
                  role="listbox"
                  className="animate-fade-in absolute bottom-full right-0 z-50 mb-2 min-w-[128px] overflow-hidden rounded-2xl border border-[#e8eaf1] bg-white py-1 shadow-[0_12px_36px_rgba(24,28,54,0.18)]"
                >
                  <div className="border-b border-[#f1f2f6] px-3 py-1.5 text-[10px] font-bold text-[#8b8fa3]">
                    音质选择
                  </div>
                  {QUALITY_OPTIONS.map((o) => {
                    const active = o.value === quality;
                    return (
                      <button
                        key={o.value}
                        type="button"
                        onClick={() => {
                          props.onQuality(o.value as QualityKey);
                          setQualityOpen(false);
                        }}
                        className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs transition ${
                          active ? "bg-[#fdf0f0] font-bold text-[#c20c0c]" : "text-[#55586d] hover:bg-[#f6f7fb]"
                        }`}
                      >
                        <span>{o.label}</span>
                        {active && <Check className="h-3 w-3 text-[#c20c0c]" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 播放倍速 */}
            <div ref={speedRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setSpeedOpen((v) => !v);
                  setQualityOpen(false);
                  setTimerOpen(false);
                }}
                className={`flex h-7 items-center gap-0.5 rounded-full px-2 text-xs transition ${
                  playbackRate !== 1 || speedOpen
                    ? "bg-amber-50 font-bold text-amber-700"
                    : "text-[#6b6f82] hover:bg-[#f2f3f7] hover:text-[#26283a]"
                }`}
                title={`播放速度 (当前: ${playbackRate}x)`}
                aria-label="播放速度"
              >
                <Gauge className="h-3.5 w-3.5" />
                {playbackRate !== 1 && <span className="font-mono text-[10px]">{playbackRate}x</span>}
              </button>

              {speedOpen && (
                <div
                  role="listbox"
                  className="animate-fade-in absolute bottom-full right-0 z-50 mb-2 min-w-[108px] overflow-hidden rounded-2xl border border-[#e8eaf1] bg-white py-1 shadow-[0_12px_36px_rgba(24,28,54,0.18)]"
                >
                  <div className="border-b border-[#f1f2f6] px-3 py-1.5 text-[10px] font-bold text-[#8b8fa3]">
                    播放速度
                  </div>
                  {SPEED_OPTIONS.map((r) => {
                    const active = r === playbackRate;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          props.onPlaybackRate(r);
                          setSpeedOpen(false);
                        }}
                        className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs transition ${
                          active ? "bg-amber-50 font-bold text-amber-800" : "text-[#55586d] hover:bg-[#f6f7fb]"
                        }`}
                      >
                        <span>{r === 1 ? "1.0x 正常" : `${r}x`}</span>
                        {active && <Check className="h-3 w-3 text-amber-700" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 跨应用悬浮歌词：对标网易云「桌面歌词」，一键开/关（仅 App 内显示） */}
            {props.isNative && props.onToggleOverlayLyric && (
              <button
                type="button"
                onClick={props.onToggleOverlayLyric}
                className={`flex h-7 items-center gap-1 rounded-full px-2 text-xs transition ${
                  props.overlayLyricOn
                    ? "bg-emerald-50 font-bold text-emerald-700"
                    : "text-[#6b6f82] hover:bg-[#f2f3f7] hover:text-[#26283a]"
                }`}
                title={
                  props.overlayLyricOn
                    ? "关闭桌面歌词（歌词小窗将从其它应用上方收起）"
                    : "开启桌面歌词：切到微信 / 桌面等其它应用时，歌词小窗依然浮在最上层"
                }
                aria-label="桌面歌词"
                aria-pressed={!!props.overlayLyricOn}
              >
                <Subtitles className="h-3.5 w-3.5" />
                {props.overlayLyricOn && <span className="font-mono text-[10px]">ON</span>}
              </button>
            )}

            {/* 定时关闭 */}
            <div ref={timerRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setTimerOpen((v) => !v);
                  setQualityOpen(false);
                  setSpeedOpen(false);
                }}
                className={`flex h-7 items-center gap-1 rounded-full px-2 text-xs transition ${
                  props.sleepMinutes > 0 || timerOpen
                    ? "bg-indigo-50 font-bold text-indigo-700"
                    : "text-[#6b6f82] hover:bg-[#f2f3f7] hover:text-[#26283a]"
                }`}
                title={`定时关闭 (当前: ${props.sleepMinutes > 0 ? props.sleepMinutes + "分钟后暂停" : "关闭"})`}
                aria-label="定时关闭"
              >
                <Moon className="h-3.5 w-3.5" />
                {props.sleepMinutes > 0 && <span className="font-mono text-[10px]">{props.sleepMinutes}m</span>}
              </button>

              {timerOpen && (
                <div
                  role="listbox"
                  className="animate-fade-in absolute bottom-full right-0 z-50 mb-2 min-w-[115px] overflow-hidden rounded-2xl border border-[#e8eaf1] bg-white py-1 shadow-[0_12px_36px_rgba(24,28,54,0.18)]"
                >
                  <div className="border-b border-[#f1f2f6] px-3 py-1.5 text-[10px] font-bold text-[#8b8fa3]">
                    定时关闭
                  </div>
                  {[
                    { value: 0, label: "关闭定时" },
                    { value: 15, label: "15 分钟" },
                    { value: 30, label: "30 分钟" },
                    { value: 45, label: "45 分钟" },
                    { value: 60, label: "60 分钟" },
                    { value: 90, label: "90 分钟" },
                  ].map((item) => {
                    const active = item.value === props.sleepMinutes;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => {
                          props.onSleepMinutes(item.value);
                          setTimerOpen(false);
                        }}
                        className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs transition ${
                          active ? "bg-indigo-50 font-bold text-indigo-700" : "text-[#55586d] hover:bg-[#f6f7fb]"
                        }`}
                      >
                        <span>{item.label}</span>
                        {active && <Check className="h-3 w-3 text-indigo-700" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 2. 音量调节（移动端隐藏，由手机物理音量键接管） */}
          <div data-testid="volume-control" className="hidden lg:flex items-center gap-1 rounded-full border border-[#e8e9f0] bg-white/60 px-1.5 py-1">
            <button
              onClick={() => props.onVolume(volume === 0 ? 0.8 : 0)}
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#86899c] transition hover:bg-[#f0eff8] hover:text-[#c20c0c] active:scale-95"
              title={volume === 0 ? "取消静音" : "静音"}
              aria-label="切换静音"
              data-testid="mute-toggle"
            >
              <VolIcon className="h-3.5 w-3.5" />
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => props.onVolume(parseFloat(e.target.value))}
              className="h-8 w-14 cursor-pointer accent-[#c20c0c] sm:h-6 sm:w-16"
              title={`音量 ${Math.round(volume * 100)}%`}
              aria-label="音量"
            />
          </div>

          {/* 3. 播放列表队列（放在最右侧，符合现代播放器惯例） */}
          <button
            onClick={props.onToggleQueue}
            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#86899c] transition hover:bg-[#f0eff8] hover:text-[#7050cb] active:scale-95"
            aria-label={`播放列表 ${queueCount} 首`}
             data-testid="queue-toggle"
            title="播放列表"
          >
            <ListMusic className="h-4 w-4" />
            {queueCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#c20c0c] px-1 text-[9px] font-bold leading-none text-white shadow-xs">
                {queueCount > 99 ? "99+" : queueCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </footer>

      {/* 歌曲操作面板（快捷图标 + 列表行；仅在有曲目时可用） */}
      {trackMenuOpen && track && (
        <TrackActionSheet
          track={track}
          isFav={isFav}
          onToggleFav={props.onToggleFav}
          onAddToQueue={props.onAddToQueue}
          onCopyLink={() => {
            void navigator.clipboard
              ?.writeText(
                `在听：${track.name} - ${track.artist}（${track.album || "单曲"}）· ${sourceName} 音源 · MusicHolo`
              )
              .catch(() => {});
          }}
          onOpenQualitySource={() => {
            setTrackMenuOpen(false);
            setQualitySheetOpen(true);
          }}
          sleepMinutes={props.sleepMinutes}
          onSleepMinutes={props.onSleepMinutes}
          onClose={() => setTrackMenuOpen(false)}
        />
      )}

      {/* 音质与音源切换面板（QQ 音质阶梯 + 聚合器跨平台换源） */}
      {qualitySheetOpen && track && props.onPlayTrack && (
        <QualitySourceSheet
          track={track}
          quality={quality}
          actualQuality={props.actualQuality}
          sourceName={sourceName}
          engine={props.engine}
          onQuality={props.onQuality}
          onPlayTrack={props.onPlayTrack}
          onClose={() => setQualitySheetOpen(false)}
        />
      )}
    </>
  );
}
