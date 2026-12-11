"use client";

import React, { useState, useRef, useEffect } from "react";
import { useDragSeek } from "@/hooks/useDragSeek";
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
  RefreshCcw,
  PictureInPicture,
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
  /** 首页迷你播放器展示的当前歌词句 */
  currentLyric?: string | null;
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
  /**
   * 失败后直接重试当前曲目。
   * 此前失败只有一个「详情」入口，用户必须先进诊断面板再点重试，
   * 多一步且不直观；失败态下「重试」应是第一动作。
   */
  onRetry?: () => void;
  onArtistClick?: (name: string) => void;
  verified?: boolean;
  /** 实际解析到的音质（可能与请求音质不同：降级/升档） */
  actualQuality?: string | null;
  /** 解析引擎（lx/native/public-direct/cross-platform） */
  engine?: string | null;
  /** 跨平台换源提示 */
  substitute?: string | null;
  /** 全屏歌词页是否正打开：用于在过渡帧里摘下封面的 view-transition-name（避免同名冲突） */
  stageOpen?: boolean;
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
  /**
   * 画中画（PiP）入口：仅 Android 原生壳且满足进入条件时由父级传入。
   * 不传 = 不渲染按钮（浏览器 / PWA / 不满足条件时）。
   */
  onEnterPiP?: () => void;
  /** 当前是否已处于画中画（按钮态：进入后图标变为「退出」语义） */
  pipInP?: boolean;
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

  // 拖拽逻辑收口到 useDragSeek，和歌词全屏页共用同一套语义
  const dragSeek = useDragSeek({ duration, onSeek: props.onSeek });
  const isSeeking = dragSeek.isSeeking;

  /**
   * 进度条显示值：拖拽时跟手指走，否则跟播放位置。
   *
   * 两条进度条（移动端顶部薄条 / 桌面端时间轴）必须共用这一个值，
   * 否则会出现上次的 bug：只给桌面条接了拖拽预览，移动端那条
   * 仍直接读 currentTime，于是手机上拖拽既不动指示也不动填充。
   */
  const dragPreview = dragSeek.previewTime;
  const displayTime = isSeeking && dragPreview !== null ? dragPreview : currentTime;
  const pct = duration > 0 ? Math.min(100, Math.max(0, (displayTime / duration) * 100)) : 0;

  const handleProgressMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    dragSeek.setPreviewTime(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * duration);
  };

  return (
    <>
    <footer
      /* 手机：让位给底部导航（含 iOS 安全区）；桌面：贴底 */
      className="fixed inset-x-0 z-40 border-t border-[var(--holo-border)] bg-[var(--holo-surface-blur)] text-[var(--holo-text-strong)] shadow-[0_-14px_42px_rgba(28,33,66,0.14)] backdrop-blur-2xl bottom-[var(--holo-mobile-nav-h,3.5rem)] sm:bottom-0"
    >
      {/* 薄型全息进度条 */}
      <div
        {...dragSeek.handlers}
        onMouseMove={!isSeeking ? handleProgressMove : undefined}
        onMouseLeave={() => !isSeeking && dragSeek.setPreviewTime(null)}
        className="group relative h-3 cursor-pointer touch-none select-none bg-[var(--holo-surface)] transition-[height] duration-200 hover:h-3.5"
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
          <span className="absolute -right-1 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-white bg-[var(--holo-red)] opacity-0 shadow-[0_0_12px_rgba(217,44,72,.65)] transition group-hover:opacity-100" />
        </div>
        {dragPreview !== null && (
          <span
            className="pointer-events-none absolute -top-8 -translate-x-1/2 rounded-md bg-[var(--holo-tooltip)] px-2 py-1 text-[10px] font-mono text-white shadow"
            style={{ left: `${(dragPreview / duration) * 100}%` }}
          >
            {formatTime(dragPreview)}
          </span>
        )}
      </div>

      {/* 主控制区：桌面端三列分布，移动端自适应紧凑。
          手机端整条坐在底部导航之上（bottom: var(--holo-mobile-nav-h)），
          导航已包含安全区，这里不能再叠一次内边距，否则内容被压进 68px 里。
          平板/桌面（sm:）贴视口底，改为让高度自身增长去承接安全区。 */}
      <div className="mx-auto flex h-[68px] max-w-[1180px] items-center justify-between gap-2 px-3 sm:h-[calc(80px+env(safe-area-inset-bottom,0px))] sm:gap-4 sm:px-5">
        {/* 左：封面与元信息 */}
        {/*
          歌名区保底 168px：封面 44px + 间距 10px 后，给文字留出约 114px，
          足够显示 7~8 个汉字。393px 实测低于这个宽度歌名就会被挤成不可读。
        */}
        <div className="flex min-w-[168px] flex-1 items-center gap-2.5 sm:min-w-0 sm:flex-[2] sm:gap-3">
          <button
            onClick={props.onOpenStage}
            /* holo-cover 与 LyricStage 的同名元素配对，浏览器对二者做形变补间
               （播放条封面「长到」全屏歌词页）。名字全局唯一：
               歌词页打开时此按钮仍在 DOM，靠 stageOpen 传入的 vtActive 摘除命名，
               否则同名元素同时存在会让整次过渡被浏览器静默丢弃。 */
            style={props.stageOpen ? undefined : { viewTransitionName: "holo-cover" }}
            className="group relative h-11 w-11 sm:h-14 sm:w-14 shrink-0 overflow-hidden rounded-xl bg-[var(--holo-surface)] shadow-sm ring-1 ring-black/5"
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
              <button
                type="button"
                onClick={props.onOpenStage}
                className="truncate text-left text-[13px] font-bold tracking-tight text-[var(--holo-text-strong)] transition-colors hover:text-[var(--holo-red)]"
                title={track ? `展开《${track.name}》播放器` : "展开播放器"}
              >
                {track?.name ?? "未在播放"}
              </button>
              {track && (
                <span className="hidden shrink-0 rounded border border-[var(--holo-border)] bg-[var(--holo-surface)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--holo-text-subtle)] sm:inline">
                  {track.platform}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--holo-text-subtle)]">
              {props.currentLyric ? (
                <button
                  type="button"
                  onClick={props.onOpenStage}
                  className="truncate text-left transition-colors hover:text-[var(--holo-red)]"
                  title="打开歌词播放器"
                >
                  {props.currentLyric}
                </button>
              ) : track && props.onArtistClick ? (
                <button
                  onClick={() => props.onArtistClick?.(track.artist.split(" / ")[0])}
                  className="truncate transition-colors hover:text-[var(--holo-red)] hover:underline"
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
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-2 py-1 text-[10px] font-medium text-rose-600 ring-1 ring-rose-100"
                  aria-label="查看解析失败详情"
                >
                  <AlertTriangle className="h-3 w-3" />
                  失败
                </button>
              )}
            </div>

            {/* 桌面端第三行：音源 / 音质 / 换源 / 失败详情 */}
            <div className="mt-1 hidden items-center gap-1.5 sm:flex">
              <span className="truncate text-[9px] text-[var(--holo-text-subtle)]">{sourceName}</span>
              {recoveryState === "recovering" && (
                <span data-testid="source-recovery-indicator" role="status" aria-live="polite" className="inline-flex shrink-0 items-center rounded bg-amber-50 px-1 py-px text-[9px] font-medium text-amber-700">正在切换音源…</span>
              )}
              {track && props.actualQuality && (
                <span
                  className="inline-flex shrink-0 items-center rounded bg-[var(--holo-surface)] px-1 py-px text-[9px] font-bold uppercase tracking-wide text-[var(--holo-text-muted)]"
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
                <>
                  {/* 失败态的第一动作是重试；「详情」用于排查，放在次要位置 */}
                  {props.onRetry && (
                    <button
                      onClick={props.onRetry}
                      title="重新解析并播放当前曲目"
                      data-testid="player-retry"
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--holo-red)] px-2 py-0.5 text-[9px] font-bold text-white transition hover:opacity-90"
                    >
                      <RefreshCcw className="h-2.5 w-2.5" />
                      重试
                    </button>
                  )}
                  <button
                    onClick={props.onShowError}
                    title={error}
                    data-testid="player-detail"
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-1.5 py-0.5 text-[9px] font-medium text-rose-600 ring-1 ring-rose-100 transition hover:bg-rose-100"
                  >
                    <AlertTriangle className="h-2.5 w-2.5" />
                    详情
                  </button>
                </>
              )}
            </div>
          </div>

          <button
            onClick={props.onToggleFav}
            disabled={!track}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-rose-50 active:scale-95 ${
              isFav ? "text-[var(--holo-red)]" : "text-[var(--holo-text-subtle)] hover:text-[var(--holo-red)]"
            } disabled:opacity-30`}
            title={isFav ? "取消收藏" : "收藏到我的音乐"}
            aria-label={isFav ? "取消收藏" : "收藏"}
             data-testid="favorite-toggle"
          >
            {/* 收藏图标放大：它是播放条里唯一的"个人动作"，视觉权重应高于切换类按钮 */}
            <Heart className={`h-[18px] w-[18px] sm:h-5 sm:w-5 ${isFav ? "fill-current" : ""}`} />
          </button>

          {/*
            这里原先有个三点「歌曲操作」按钮，已移除。
            它的全部功能在歌词详情页顶栏的同名面板里都有，
            主页播放条保留它属于重复入口，还占掉 40px ——
            而 393px 窄屏正是靠这 40px 才能让歌名显示完整。
          */}
        </div>

        {/* 中：播放控制 + 进度读数 */}
        {/*
          窄屏允许收缩（shrink），并给左侧歌名留出保底宽度。
          原先这里是 shrink-0，固定宽度总和超过 393px 视口，
          于是 flex-1 的歌名区被压成 0 宽，歌名彻底不可见。
        */}
        <div className="flex min-w-0 shrink flex-col items-center justify-center gap-0.5 sm:shrink-0 sm:flex-[3] sm:gap-1">
          <div className="flex items-center gap-1.5 sm:gap-3">
            {/*
              播放模式按钮在窄屏隐藏。
              393px 实测：中间控制区占 182px，把左侧歌名挤到 0 宽 —— 歌名完全看不见。
              歌名是播放器最核心的信息，播放模式是次要功能且在歌词页仍可切换，
              所以窄屏优先保住歌名。
            */}
            <button
              onClick={props.onCycleMode}
              className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-full transition active:scale-95 sm:flex ${
                playMode === "heartbeat"
                  ? "bg-rose-50 text-rose-500 shadow-2xs animate-pulse"
                  : "text-[var(--holo-text-subtle)] hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-violet)]"
              }`}
              title={MODE_LABEL[playMode]}
              aria-label={MODE_LABEL[playMode]}
            >
              <ModeIcon className="h-4 w-4" />
            </button>
            <button
              onClick={props.onPrev}
              disabled={!track}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--holo-text-muted)] transition hover:bg-[var(--holo-surface)] hover:text-[var(--holo-red)] active:scale-95 disabled:opacity-40 sm:h-9 sm:w-9"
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
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--holo-text-muted)] transition hover:bg-[var(--holo-surface)] hover:text-[var(--holo-red)] active:scale-95 disabled:opacity-40 sm:h-9 sm:w-9"
              title="下一首"
              aria-label="下一首"
            >
              <SkipForward className="h-4 w-4 sm:h-5 sm:w-5 fill-current" />
            </button>
          </div>

          {/* 移动端时间读数：居中放置在播放控制正下方，清晰舒适 */}
          <div className="flex sm:hidden items-center justify-center font-mono text-[9.5px] tabular-nums text-[var(--holo-text-subtle)]">
            <span className="font-semibold text-[var(--holo-text-muted)]">{formatTime(currentTime)}</span>
            <span className="mx-1 text-[var(--holo-text-subtle)]">/</span>
            <span>{formatTime(duration)}</span>
          </div>

          {/* 桌面端完整时间轴与进度条 */}
          <div className="hidden sm:flex w-full items-center gap-2 text-[11px] text-[var(--holo-text-subtle)]">
            <span className="w-10 shrink-0 text-right font-mono tabular-nums">{formatTime(currentTime)}</span>
            <div
              {...dragSeek.handlers}
              onMouseMove={!isSeeking ? handleProgressMove : undefined}
              onMouseLeave={() => !isSeeking && dragSeek.setPreviewTime(null)}
              className="group relative h-3 flex-1 cursor-pointer touch-none select-none rounded-full bg-[var(--holo-surface)] transition-all hover:h-3.5"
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
              {dragPreview !== null && (
                <span
                  className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md bg-[var(--holo-tooltip)] px-2 py-0.5 text-[10px] font-mono text-white shadow"
                  style={{ left: `${(dragPreview / duration) * 100}%` }}
                >
                  {formatTime(dragPreview)}
                </span>
              )}
            </div>
            <span className="w-10 shrink-0 font-mono tabular-nums">{formatTime(duration)}</span>
          </div>
        </div>

        {/* 右：音频参数 / 音量 / 播放队列（歌词与舞台入口已收进设置中心） */}
        <div className="flex shrink-0 items-center justify-end gap-1 sm:min-w-0 sm:flex-[2] sm:gap-2">
          {/* 1. 音频控制组（音质、倍速、定时关闭：小屏收起，交给设置中心） */}
          <div className="hidden md:flex items-center gap-0.5 rounded-full border border-[var(--holo-border)] bg-[var(--holo-surface)] p-0.5 shadow-2xs">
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
                  qualityOpen ? "bg-[var(--holo-surface-active)] text-[var(--holo-red)]" : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface)] hover:text-[var(--holo-text-strong)]"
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
                  className="animate-fade-in absolute bottom-full right-0 z-50 mb-2 min-w-[128px] overflow-hidden rounded-2xl border border-[var(--holo-border)] bg-[var(--holo-surface)] py-1 shadow-[0_12px_36px_rgba(24,28,54,0.18)]"
                >
                  <div className="border-b border-[var(--holo-border)] px-3 py-1.5 text-[10px] font-bold text-[var(--holo-text-subtle)]">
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
                          active ? "bg-[var(--holo-surface-active)] font-bold text-[var(--holo-red)]" : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)]"
                        }`}
                      >
                        <span>{o.label}</span>
                        {active && <Check className="h-3 w-3 text-[var(--holo-red)]" />}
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
                    : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface)] hover:text-[var(--holo-text-strong)]"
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
                  className="animate-fade-in absolute bottom-full right-0 z-50 mb-2 min-w-[108px] overflow-hidden rounded-2xl border border-[var(--holo-border)] bg-[var(--holo-surface)] py-1 shadow-[0_12px_36px_rgba(24,28,54,0.18)]"
                >
                  <div className="border-b border-[var(--holo-border)] px-3 py-1.5 text-[10px] font-bold text-[var(--holo-text-subtle)]">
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
                          active ? "bg-amber-50 font-bold text-amber-800" : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)]"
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
                    : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface)] hover:text-[var(--holo-text-strong)]"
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

            {/*
              画中画（PiP）：仅 Android 原生壳、播放中且未在 PiP 时由父级给入口。
              进入后按钮态切换为「退出」语义；点击通过 onEnterPiP 走
              useNativePiP 的桥（原生 Activity.enterPictureInPictureMode）。
              浏览器 / PWA 下父级不传 onEnterPiP，按钮不渲染。
            */}
            {props.onEnterPiP && (
              <button
                type="button"
                onClick={props.onEnterPiP}
                className={`flex h-7 items-center gap-1 rounded-full px-2 text-xs transition ${
                  props.pipInP
                    ? "bg-emerald-50 font-bold text-emerald-700"
                    : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface)] hover:text-[var(--holo-text-strong)]"
                }`}
                title={props.pipInP ? "退出画中画：点按小窗上的关闭按钮或切回本应用" : "进入画中画：切到别的应用时画面收进角落小窗，音乐继续播放"}
                aria-label={props.pipInP ? "退出画中画" : "进入画中画"}
                aria-pressed={!!props.pipInP}
                data-testid="pip-toggle"
              >
                <PictureInPicture className="h-3.5 w-3.5" />
                {props.pipInP && <span className="font-mono text-[10px]">ON</span>}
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
                    : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface)] hover:text-[var(--holo-text-strong)]"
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
                  className="animate-fade-in absolute bottom-full right-0 z-50 mb-2 min-w-[115px] overflow-hidden rounded-2xl border border-[var(--holo-border)] bg-[var(--holo-surface)] py-1 shadow-[0_12px_36px_rgba(24,28,54,0.18)]"
                >
                  <div className="border-b border-[var(--holo-border)] px-3 py-1.5 text-[10px] font-bold text-[var(--holo-text-subtle)]">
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
                          active ? "bg-indigo-50 font-bold text-indigo-700" : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)]"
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
          <div data-testid="volume-control" className="hidden lg:flex items-center gap-1 rounded-full border border-[var(--holo-border)] bg-[var(--holo-surface)] px-1.5 py-1">
            <button
              onClick={() => props.onVolume(volume === 0 ? 0.8 : 0)}
              className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--holo-text-subtle)] transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-red)] active:scale-95"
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
            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--holo-text-subtle)] transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-violet)] active:scale-95"
            aria-label={`播放列表 ${queueCount} 首`}
             data-testid="queue-toggle"
            title="播放列表"
          >
            <ListMusic className="h-4 w-4" />
            {queueCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--holo-red)] px-1 text-[9px] font-bold leading-none text-white shadow-xs">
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
