"use client";

/**
 * 页面组合层：
 *  - MeView       个人中心（最近播放 / 收藏 / 歌单 三页签头）
 *  - SettingsPage 设置中心（左侧子导航式：主题风格 / 播放与歌词 / 音源策略 / 资料 / 关于）
 * 曲目列表等重内容仍由 page.tsx 的组合区渲染，保持单一数据流。
 */

import React, { useRef, useState } from "react";
import { getSyncManager } from "@/lib/sync";
import {
  Activity,
  Code2,
  DatabaseBackup,
  Download,
  Upload,
  Gauge,
  Heart,
  HeartPulse,
  History,
  Info,
  ListMusic,
  MonitorSmartphone,
  Moon,
  Palette,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  Sparkles,
  Sun,
  Subtitles,
  UserRound,
  Volume2,
  Waves,
  Workflow,
  ExternalLink,
  Shield,
  KeyRound,
  LogOut,
  Check,
  Camera,
  Loader2,
  Headphones,
  Laptop,
  Smartphone,
  Trash2,
  AlertTriangle,
  Trophy,
  ChevronDown,
  MonitorPlay,
  Server,
  Settings2,
  RotateCcw,
} from "lucide-react";
import { Alert, SectionHeader, SegmentedControl, Surface } from "@/components/ui";
import AccountRecoveryPanel from "@/components/features/AccountRecoveryPanel";
import HoloThemeSwitch from "@/components/netease/HoloThemeSwitch";
import { FloatingLyricConfig, LyricStageConfig } from "@/components/netease/FloatingLyricSettings";
import { SCENE_LIBRARY_GROUPS } from "@/components/netease/LyricScene";
import { useSettings, sanitizeServerUrl, resetSettings, type HoloThemeId, type HoloScheme, type StageLyricColorKey } from "@/lib/settings";
import { DEFAULT_CONFIG, serializeDefaultConfig } from "@/lib/defaultConfig";
import type { FloatingLyricSettings } from "@/lib/floatingLyric";
import type { HoloThemeOption } from "@/components/netease/HoloThemeSwitch";
import { QUALITY_OPTIONS, type PlayMode, type QualityKey } from "@/lib/platforms";
import { EQ_PRESETS } from "@/lib/audioEq";
import { DATA_FLOW_STEPS, HISTORY_MODE, PLAY_MODE, RESOLVE_STRATEGY, type HistoryMode } from "@/lib/constants";
import { errMsg } from "@/lib/errors";
import { isAppRuntime, appFetch, readLocalAvatar, writeLocalAvatar } from "@/lib/appRuntime";
import { useLocalHour } from "@/hooks/useLocalTime";
import type { ViewId } from "@/components/netease/NeteaseHeader";

/* ============================ 个人中心 ============================ */

const ME_TABS: Array<{
  id: "history" | "ranking" | "favorites" | "playlists";
  label: string;
  shortLabel: string;
  icon: React.ElementType;
}> = [
  // 最近播放与听歌排行是两个不同功能：
  //   前者 = 按时间线记录「听过什么」（同一首歌只占一条）；
  //   后者 = 按统计窗口记录「同一首歌听了多少次」并排序。因此各自独立入口。
  { id: "history", label: "最近播放", shortLabel: "最近", icon: History },
  { id: "ranking", label: "听歌排行", shortLabel: "排行", icon: Trophy },
  { id: "favorites", label: "我的收藏", shortLabel: "收藏", icon: Heart },
  { id: "playlists", label: "我的歌单", shortLabel: "歌单", icon: ListMusic },
];

export function MeView({
  view,
  nickname,
  avatar,
  onAvatarChange,
  favCount,
  historyCount,
  playlistCount,
  historyMode,
  onTab,
}: {
  view: ViewId;
  nickname: string;
  avatar?: string | null;
  onAvatarChange?: (newAvatar: string) => void;
  favCount: number;
  historyCount: number;
  playlistCount: number;
  /** 当前历史视图模式：同一首歌只占一条（recent）还是按次数排行（top） */
  historyMode: HistoryMode;
  onTab: (tab: "history" | "ranking" | "favorites" | "playlists") => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [localAvatar, setLocalAvatar] = useState(() => isAppRuntime ? readLocalAvatar() : "");
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const effectiveAvatar = avatar || localAvatar;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("请选择图片格式文件");
      return;
    }
    setUploading(true);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // 创建 128x128 压缩画布
        const canvas = document.createElement("canvas");
        const size = 128;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          setUploading(false);
          return;
        }

        // 居中正方形等比裁剪
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

        // 输出为轻量 WebP/JPEG Base64 格式
        const compressedBase64 = canvas.toDataURL("image/webp", 0.85);

        const saveAvatar = isAppRuntime
          ? Promise.resolve({ success: true, local: true })
          : appFetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "updateAvatar", avatar: compressedBase64 }) }).then((r) => r.json());
        saveAvatar.then((data) => {
            if (data.success) { if (isAppRuntime) { writeLocalAvatar(compressedBase64); setLocalAvatar(compressedBase64); } if (onAvatarChange) onAvatarChange(compressedBase64); }
          })
          .catch(() => {})
          .finally(() => {
            setUploading(false);
          });
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  /**
   * 时段问候：不能用 new Date().getHours() 直出 —— SSR（容器 UTC）
   * 与浏览器（+08）的小时数不同，SSR 文本与 hydration 首帧不一致
   * 会触发 React #418 整树降级。hook 首帧给固定值、挂载后刷新真实时段。
   */
  const hour = useLocalHour();
  const greeting = hour < 6 ? "夜深了，来首治愈纯音" : hour < 11 ? "早上好，用音乐醒脑" : hour < 18 ? "下午好，让旋律透口气" : "晚上好，把耳朵交给 Holo";
  // 页签高亮：历史视图按当前模式落在「最近播放」或「听歌排行」上
  const activeTab: "history" | "ranking" | "favorites" | "playlists" =
    view === "history"
      ? historyMode === HISTORY_MODE.top
        ? "ranking"
        : "history"
      : view === "favorites"
      ? "favorites"
      : "playlists";

  return (
    <div className="space-y-4">
      {/* 隐藏的图片文件选择器 */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* 个人概览卡 */}
      <div className="holo-card relative overflow-hidden rounded-2xl">
        <div className="absolute inset-0 bg-gradient-to-br from-[var(--holo-surface)] via-white/85 to-[#f6f2fb]" />
        <div className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-[var(--holo-red)]/8 blur-2xl" />
        <div className="relative flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:gap-4 sm:p-5">
          <div className="flex items-center gap-3">
            {/* 头像区域：支持点击唤起本地图片上传与压缩 */}
            <div className="relative group cursor-pointer" onClick={() => fileInputRef.current?.click()} title="点击更换个性头像">
              {effectiveAvatar ? (
                /* 本地上传并压缩后的 base64 头像：next/image 优化器不吃 data URL，
                   且 48/64px 头像非 LCP 元素（CommentsPanel 同取舍） */
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={effectiveAvatar}
                  alt={nickname}
                  className="h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-white shadow-md transition duration-200 group-hover:brightness-90 sm:h-16 sm:w-16 sm:ring-4 sm:shadow-[0_10px_24px_rgba(0,0,0,0.12)]"
                />
              ) : (
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#ff9d9d] via-[var(--holo-red)] to-[#7b67ad] text-lg font-black text-white shadow-md ring-2 ring-white transition duration-200 group-hover:scale-105 sm:h-16 sm:w-16 sm:text-2xl sm:ring-4 sm:shadow-[0_10px_24px_rgba(194,12,12,.28)]">
                  {nickname.slice(0, 1)}
                </span>
              )}
              <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 text-white opacity-0 transition duration-200 group-hover:opacity-100">
                {uploading ? <Loader2 className="h-4 w-4 animate-spin sm:h-5 sm:w-5" /> : <Camera className="h-4 w-4 sm:h-5 sm:w-5" />}
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-base font-black tracking-tight text-[var(--holo-text-strong)] sm:text-xl">{nickname}</h2>
                <span className="rounded bg-black/5 px-1.5 py-0.5 text-[9px] font-medium text-[var(--holo-text-subtle)] sm:hidden">
                  {greeting}
                </span>
              </div>
              <p className="mt-0.5 hidden truncate text-[11px] text-[var(--holo-text-subtle)] sm:block">{greeting} · 点击头像可上传更换个性头像</p>
              {/* 移动端紧凑型数据摘要：直接贴在名字下方，轻量不占空间 */}
              <div className="mt-1 flex items-center gap-3 text-[11px] text-[var(--holo-text-muted)] sm:hidden">
                <span className="flex items-center gap-1 font-semibold text-[var(--holo-text-strong)]">
                  <Heart className="h-3 w-3 text-[var(--holo-red)]" />
                  {favCount} <span className="font-normal text-[var(--holo-text-subtle)]">收藏</span>
                </span>
                <span className="text-[var(--holo-text-subtle)]">·</span>
                <span className="flex items-center gap-1 font-semibold text-[var(--holo-text-strong)]">
                  <History className="h-3 w-3 text-blue-500" />
                  {historyCount} <span className="font-normal text-[var(--holo-text-subtle)]">足迹</span>
                </span>
                <span className="text-[var(--holo-text-subtle)]">·</span>
                <span className="flex items-center gap-1 font-semibold text-[var(--holo-text-strong)]">
                  <ListMusic className="h-3 w-3 text-purple-500" />
                  {playlistCount} <span className="font-normal text-[var(--holo-text-subtle)]">歌单</span>
                </span>
              </div>
            </div>
          </div>

          {/* 桌面端保留独立数据统计方块 */}
          <div className="hidden sm:flex sm:items-center sm:gap-2 sm:ml-auto">
            {(
              [
                { label: "收藏", n: favCount, icon: Heart },
                { label: "足迹", n: historyCount, icon: History },
                { label: "歌单", n: playlistCount, icon: ListMusic },
              ] as const
            ).map((s) => (
              <div
                key={s.label}
                className="min-w-[64px] rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)]/85 px-3 py-2 text-center"
              >
                <p className="flex items-center justify-center gap-1 text-sm font-black text-[var(--holo-text-strong)]">
                  <s.icon className="h-3 w-3 text-[var(--holo-red)]" />
                  {s.n > 999 ? "999+" : s.n}
                </p>
                <p className="mt-0.5 text-[9px] text-[var(--holo-text-subtle)]">{s.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 页签：手机端短文本轻快，桌面端完整文本 */}
      <div
        className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-full border border-[var(--holo-border)] bg-[var(--holo-surface)]/80 p-1 shadow-sm backdrop-blur"
        role="tablist"
        aria-label="个人中心页签"
      >
        {ME_TABS.map((t) => {
          const active = activeTab === t.id;
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active}
              onClick={() => onTab(t.id)}
              className={`flex shrink-0 flex-1 items-center justify-center gap-1 rounded-full px-2 py-1.5 text-[12px] whitespace-nowrap transition-all duration-200 sm:gap-1.5 sm:px-3 sm:py-2 sm:text-[13px] ${
                active
                  ? "bg-[var(--holo-fill)] font-bold text-white shadow-[0_4px_14px_color-mix(in_srgb,var(--holo-red)_35%,transparent)]"
                  : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="sm:hidden">{t.shortLabel}</span>
              <span className="hidden sm:inline">{t.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ============================ 设置中心 ============================ */

function SettingRow({
  icon: Icon,
  title,
  desc,
  children,
}: {
  icon: React.ElementType;
  title: string;
  desc?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 border-b border-[var(--holo-border)] px-4 py-3.5 last:border-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 items-start gap-2.5 pt-0.5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--holo-surface-hover)] text-[var(--holo-text-muted)]">
          <Icon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-[var(--holo-text-strong)]">{title}</p>
          {desc && <p className="mt-0.5 text-[10px] leading-relaxed text-[var(--holo-text-subtle)]">{desc}</p>}
        </div>
      </div>
      <div className="w-full shrink-0 sm:w-auto sm:min-w-[220px]">{children}</div>
    </div>
  );
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 rounded-full transition-colors duration-200 ${on ? "bg-[var(--holo-red)]" : "bg-[var(--holo-surface-hover)]"}`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-[var(--holo-surface)] shadow transition-transform duration-200 ${on ? "translate-x-[22px]" : "translate-x-0.5"}`}
      />
    </button>
  );
}

/** 可折叠内容卡片（抽屉手风琴式）：将复杂/高阶选项整洁收拢，支持带状态预览 */
function CollapsibleCard({
  icon: Icon,
  title,
  desc,
  preview,
  isOpen,
  onToggle,
  children,
}: {
  icon: React.ElementType;
  title: string;
  desc?: string;
  preview?: React.ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="border-b border-[var(--holo-border)] last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-black/[0.02]"
        aria-expanded={isOpen}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--holo-tint-9)] text-[var(--holo-red)]">
            <Icon className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[13px] font-semibold text-[var(--holo-text-strong)]">{title}</span>
              {preview}
            </div>
            {desc && <p className="mt-0.5 truncate text-[10px] text-[var(--holo-text-subtle)]">{desc}</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--holo-text-subtle)]">
          <span className="hidden sm:inline">{isOpen ? "收起" : "展开定制"}</span>
          <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
        </div>
      </button>
      {isOpen && <div className="border-t border-[var(--holo-border)] bg-[var(--holo-surface-sunken)]/40 animate-fade-in">{children}</div>}
    </div>
  );
}

/**
 * 设置中心的分区划分原则：**一个分区只回答一个问题**。
 *   appearance → "界面长什么样"
 *   playback   → "声音怎么放"
 *   lyrics     → "歌词怎么显示"（含页面内浮层、桌面/跨应用小窗）
 *   source     → "声音从哪来"
 *   account    → "我是谁、谁能用"
 *   about      → "技术服务信息"（版本、数据流、启动地址等排障项）
 *
 * 曾经把「桌面歌词」「音质」「启动地址」全堆在「播放与歌词」里，
 * 一个分区同时管播放行为 / 歌词外观 / 网络连接三件事，用户找不到东西、
 * 也容易误触救急项。按上面这条线拆开后每个分区职责单一。
 */
type SettingsSectionId = "appearance" | "playback" | "lyrics" | "source" | "account" | "about";


/** 设置中心小节（左侧子导航驱动；对标网易云音乐客户端设置页骨架） */
const SETTINGS_SECTIONS: Array<{ id: SettingsSectionId; label: string; icon: React.ElementType; hint: string }> = [
  { id: "appearance", label: "主题外观", icon: Palette, hint: "全屏视觉：主题配色与舞台场景" },
  { id: "playback", label: "播放", icon: Gauge, hint: "只管声音：音质 · 模式 · 倍速 · 定时 · 输出设备" },
  { id: "lyrics", label: "歌词", icon: Subtitles, hint: "只管歌词：页面浮层、桌面小窗与全部外观细节" },
  { id: "source", label: "音源与解析", icon: Code2, hint: "决定播放器从哪里取到声音" },
  { id: "account", label: "账号与安全", icon: Shield, hint: "个人资料 · 修改密码 · 设备与权限 · 注销与退出" },
  { id: "about", label: "关于 · 排障", icon: Workflow, hint: "版本信息 · 数据流 · 启动地址（连不上时来这里）" },
];

export function SettingsPage({
  nickname,
  onNicknameChange,
  visualTheme,
  onThemeChange,
  colorScheme,
  onColorSchemeChange,
  activeTheme,
  floatingLyric,
  onToggleFloatingLyric,
  initialSection,
  quality,
  onQuality,
  playMode,
  onPlayMode,
  volume,
  onVolume,
  playbackRate,
  onPlaybackRate,
  sleepMinutes,
  onSleepMinutes,
  strategy,
  onStrategyChange,
  publicFallback,
  autoQuality,
  onAutoQuality,
  onPublicFallback,
  onOpenHub,
  onOpenBench,
  authUser,
  onOpenAuth,
  onLogout,
  onSetAudioSink,
}: {
  nickname: string;
  onNicknameChange: (v: string) => void;
  visualTheme: HoloThemeId;
  onThemeChange: (t: HoloThemeId) => void;
  colorScheme: HoloScheme;
  onColorSchemeChange: (s: HoloScheme) => void;
  activeTheme: HoloThemeOption;
  floatingLyric: boolean;
  onToggleFloatingLyric: () => void;
  /** 进入设置中心时默认展开的小节（悬浮歌词 / 歌词页的设置图标会指定它） */
  initialSection?: SettingsSectionId;
  quality: QualityKey;
  onQuality: (q: QualityKey) => void;
  playMode: PlayMode;
  onPlayMode: (m: PlayMode) => void;
  volume: number;
  onVolume: (v: number) => void;
  playbackRate: number;
  onPlaybackRate: (v: number) => void;
  sleepMinutes: number;
  onSleepMinutes: (m: number) => void;
  strategy: "single" | "auto";
  onStrategyChange: (s: "single" | "auto") => void;
  publicFallback: boolean;
  autoQuality: boolean;
  onAutoQuality: (v: boolean) => void;
  onPublicFallback: (v: boolean) => void;
  onOpenHub: () => void;
  onOpenBench: () => void;
  authUser?: { id: number; username: string; displayName?: string | null; isAdmin?: boolean } | null;
  onOpenAuth?: () => void;
  onLogout?: () => void;
  onSetAudioSink?: (deviceId: string) => Promise<boolean>;
}) {
  const [draftName, setDraftName] = useState(nickname);
  const [section, setSection] = useState<SettingsSectionId>(initialSection ?? "appearance");

  // 悬浮歌词与歌词页配置（与悬浮窗实时同步）
  const [appSettings, patchSettings] = useSettings();
  const floating = appSettings.floating;
  const setFloating = <K extends keyof FloatingLyricSettings>(k: K, v: FloatingLyricSettings[K]) =>
    patchSettings({ floating: { ...appSettings.floating, [k]: v } });

  // 高阶与重型配置项折叠状态（默认收起，若由歌词舞台入口进入则自动展开舞台配置）
  const [stageConfigOpen, setStageConfigOpen] = useState(initialSection === "appearance");
  const [floatingConfigOpen, setFloatingConfigOpen] = useState(false);
  // 自定义歌词背景图：隐藏 file input（放在外层，重复选同一文件也能再次触发）
  const stageBgFileRef = React.useRef<HTMLInputElement | null>(null);
  const [pwdPanelOpen, setPwdPanelOpen] = useState(false);

  /**
   * 安卓壳「启动地址」编辑态
   * ------------------------------------------------------------------
   * 网页版与 APK 用同一套前端代码，所以这里不区分环境去渲染不同 UI：
   * 输入框默认回填持久化值，用户改动只影响本地草稿，点「保存」才写回。
   * 这样就不需要「effect 里同步 state」，避免无谓的级联渲染。
   */
  const [serverUrlDraft, setServerUrlDraft] = useState(appSettings.serverUrl || "");
  const [serverUrlMsg, setServerUrlMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  /** 启动地址默认折叠：这是「救急项」，平时不该占据设置面板的视觉重心 */
  const [serverUrlOpen, setServerUrlOpen] = useState(false);
  /** 运行诊断：采集/解析的端侧账本，导出给排障用（只含端点名/状态码/耗时） */
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagMsg, setDiagMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [isNativeShell, setIsNativeShell] = useState(false);
  React.useEffect(() => {
    let alive = true;
    void import("@capacitor/core")
      .then((m) => {
        if (alive) setIsNativeShell(Boolean(m?.Capacitor?.isNativePlatform?.()));
      })
      .catch(() => {
        /* 浏览器环境：没有 Capacitor，保持 false */
      });
    return () => {
      alive = false;
    };
  }, []);

  /** 应用新的服务器地址：写入本地存储后让 WebView 重新加载指向新地址 */
  const applyServerUrl = () => {
    const clean = sanitizeServerUrl(serverUrlDraft);
    if (clean === null) {
      setServerUrlMsg({ type: "err", text: "地址格式不对，示例：192.168.0.195:3001 或 https://xxx.cpolar.top" });
      return;
    }
    patchSettings({ serverUrl: clean ?? "" });
    setServerUrlMsg({
      type: "ok",
      text: clean ? `已保存：${clean}，App 正在重新加载…` : "已恢复默认地址，App 正在重新加载…",
    });
    // 立即跳转：Capacitor 的 WebView 会带着新地址重新打开页面，
    // 本地存储是持久化的，所以新页面起来后读到的就是刚保存的值。
    globalThis.setTimeout(() => {
      const target = clean || globalThis.location.origin;
      if (target && target !== globalThis.location.origin) globalThis.location.href = target;
      else globalThis.location.reload();
    }, 600);
  };

  /**
   * 本地数据备份与恢复
   * ------------------------------------------------------------------
   * App 内（无服务端模式）收藏、歌单、历史全部只存在 WebView 的 localStorage 里。
   * 系统清理应用数据、换机、或 localStorage 写满触发自愈裁剪，这些数据都会丢，
   * 而且丢了没有任何补救手段。所以必须给用户一个能自己导出成文件的出口。
   */
  const [backupMsg, setBackupMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  /** 默认初始化配置：折叠卡片 + 操作结果提示 */
  const [defaultConfigOpen, setDefaultConfigOpen] = useState(false);
  const [defaultConfigMsg, setDefaultConfigMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  /** 一键恢复默认配置：只重置本机偏好，收藏/歌单/历史不动 */
  const restoreDefaults = () => {
    try {
      resetSettings();
      setDefaultConfigMsg({ type: "ok", text: "已恢复默认配置，主题、播放、歌词与音源策略均回到出厂状态" });
    } catch (e) {
      setDefaultConfigMsg({ type: "err", text: `恢复失败：${e instanceof Error ? e.message : String(e)}` });
    }
  };

  /** 导出默认配置清单（JSON 文件），供部署核对与文档化 */
  const exportDefaults = () => {
    try {
      const blob = new Blob([serializeDefaultConfig()], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      const a = document.createElement("a");
      a.href = url;
      a.download = `music-holo-default-config-${stamp}.json`;
      a.click();
      globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDefaultConfigMsg({ type: "ok", text: "已导出默认配置清单" });
    } catch (e) {
      setDefaultConfigMsg({ type: "err", text: `导出失败：${e instanceof Error ? e.message : String(e)}` });
    }
  };

  /** 导出为 JSON 文件下载 */
  const exportBackup = async () => {
    try {
      const { appLocalStore } = await import("@/lib/appLocalStore");
      const backup = appLocalStore.exportBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      const a = document.createElement("a");
      a.href = url;
      a.download = `music-holo-backup-${stamp}.json`;
      a.click();
      // 立即释放：Blob URL 不回收会一直占着内存
      globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackupMsg({
        type: "ok",
        text: `已导出 ${backup.favorites.length} 首收藏 / ${backup.playlists.length} 个歌单 / ${backup.history.length} 条历史`,
      });
    } catch (e) {
      setBackupMsg({ type: "err", text: `导出失败：${e instanceof Error ? e.message : String(e)}` });
    }
  };

  /**
   * 导出运行诊断账本。
   *
   * 只导出端点名、状态码、耗时与错误摘要（见 diagnosticLedger.sanitizeDiagText），
   * 不含完整 URL 与账号信息，用户可以放心回传。
   */
  const exportDiagnostics = async () => {
    try {
      const { readLedger, exportLedger, summarize } = await import("@/lib/diagnosticLedger");
      const entries = readLedger();
      if (!entries.length) {
        setDiagMsg({ type: "err", text: "还没有诊断记录：先搜索或播放几首歌，再回来导出" });
        return;
      }
      const rows = summarize(entries);
      const failed = rows.filter((r) => r.rate !== "100%").length;
      const blob = new Blob(
        [
          exportLedger(entries, {
            appVersion: isNativeShell ? "android-1.0" : "web",
            platform: isNativeShell ? "android" : "web",
          }),
        ],
        { type: "application/json" }
      );
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      const a = document.createElement("a");
      a.href = url;
      a.download = `music-holo-diagnostics-${stamp}.json`;
      a.click();
      globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDiagMsg({
        type: failed ? "err" : "ok",
        text: `已导出 ${entries.length} 条记录 · ${rows.length} 个端点${failed ? `，其中 ${failed} 个有失败` : "，全部成功"}`,
      });
    } catch (e) {
      setDiagMsg({ type: "err", text: `导出失败：${e instanceof Error ? e.message : String(e)}` });
    }
  };

  /** 从用户选中的 JSON 文件恢复（合并模式：不覆盖现有数据） */
  const restoreBackup = async (file: File) => {    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const { appLocalStore } = await import("@/lib/appLocalStore");
      const result = appLocalStore.importBackup(parsed, "merge");
      if (!result.success) {
        setBackupMsg({ type: "err", text: "备份文件格式不对，或内容已损坏" });
        return;
      }
      setBackupMsg({
        type: "ok",
        text: `已恢复：收藏 ${result.favoritesCount} 首 / 歌单 ${result.playlistsCount} 个，正在刷新…`,
      });
      globalThis.setTimeout(() => globalThis.location.reload(), 900);
    } catch (e) {
      setBackupMsg({ type: "err", text: `恢复失败：${e instanceof Error ? e.message : String(e)}` });
    }
  };

  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwdMsg, setPwdMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [pwdSubmitting, setPwdSubmitting] = useState(false);
  const [audioDevices, setAudioDevices] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [selectedSink, setSelectedSink] = useState<string>("default");

  // 账号注销对话框状态
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteMsg, setDeleteMsg] = useState<string | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  // 管理员开关状态
  React.useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices().then((devs) => {
        const outs = devs
          .filter((d) => d.kind === "audiooutput")
          .map((d, i) => ({
            deviceId: d.deviceId,
            label: d.label || `外接音频输出设备 ${i + 1}`,
          }));
        if (outs.length > 0) setAudioDevices(outs);
      }).catch(() => {});
    }
  }, []);

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePassword) {
      setDeleteMsg("请输入登录密码以确认身份");
      return;
    }
    setDeleteSubmitting(true);
    setDeleteMsg(null);
    try {
      const res = await appFetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "deleteAccount", password: deletePassword }) });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setDeleteMsg(errMsg(data.error) || "注销失败");
      } else {
        alert("账号及个人数据已安全注销");
        window.location.reload();
      }
    } catch (err: unknown) {
      setDeleteMsg(errMsg(err));
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPassword || !newPassword) {
      setPwdMsg({ type: "err", text: "请填写完整旧密码与新密码" });
      return;
    }
    if (newPassword.length < 6) {
      setPwdMsg({ type: "err", text: "新密码至少需要 6 位" });
      return;
    }
    setPwdSubmitting(true);
    setPwdMsg(null);
    try {
      const res = await appFetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "changePassword", oldPassword, newPassword }) });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setPwdMsg({ type: "err", text: errMsg(data.error) || "修改失败" });
      } else {
        setPwdMsg({ type: "ok", text: "密码修改成功！" });
        setOldPassword("");
        setNewPassword("");
      }
    } catch (err: unknown) {
      setPwdMsg({ type: "err", text: errMsg(err) });
    } finally {
      setPwdSubmitting(false);
    }
  };

  const qualityCompact = QUALITY_OPTIONS.slice(0, 5);
  const current = SETTINGS_SECTIONS.find((s) => s.id === section) ?? SETTINGS_SECTIONS[0];

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      {/* ◎ 左侧子导航：紧凑宽度（168px），条目 h-9，杜绝大面积空白 */}
      <aside className="holo-card w-full shrink-0 overflow-hidden rounded-2xl lg:sticky lg:top-32 lg:w-[172px]">
        <div className="hidden items-center gap-2 border-b border-[var(--holo-border)] px-3.5 py-2.5 lg:flex">
          <Sparkles className="h-3.5 w-3.5 text-[var(--holo-red)]" />
          <span className="text-[11px] font-bold tracking-wide text-[var(--holo-text-muted)]">设置中心</span>
        </div>
        <nav className="flex gap-1 overflow-x-auto p-2 no-scrollbar lg:flex-col lg:gap-0.5" aria-label="设置分类">
          {SETTINGS_SECTIONS.map((s) => {
            const Icon = s.icon;
            const active = section === s.id;
            return (
              <button
                key={s.id}
                onClick={() => setSection(s.id)}
                aria-current={active ? "true" : undefined}
                title={s.label}
                aria-label={s.label}
                 data-testid={`settings-section-${s.id}`}
                className={`flex h-10 shrink-0 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] transition-all duration-150 lg:h-9 lg:w-full lg:flex-none lg:justify-start ${
                  active
                    ? "bg-[var(--holo-tint-9)] font-bold text-[var(--holo-red)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--holo-red)_25%,transparent)]"
                    : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"
                }`}
              >
                <Icon className={`h-[17px] w-[17px] shrink-0 lg:h-[15px] lg:w-[15px] ${active ? "" : "text-[var(--holo-text-subtle)]"}`} />
                {/* 手机端只留图标（5 个分类一屏摆得下），桌面端才显示文字 */}
                <span className="hidden lg:inline">{s.label}</span>
              </button>
            );
          })}
        </nav>
        <p className="hidden border-t border-[var(--holo-border)] px-3.5 py-2.5 text-[10px] leading-relaxed text-[var(--holo-text-subtle)] lg:block">
          全部设置仅保存在本机浏览器
        </p>
      </aside>

      {/* ◎ 右侧内容列：限宽避免超宽行拉伸造成的空隙 */}
      <div className="min-w-0 flex-1 space-y-4 lg:max-w-[760px]">
        {/* 小节标题 */}
        <div className="flex items-center gap-2.5 px-0.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--holo-tint-10)] text-[var(--holo-red)]">
            <current.icon className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-[15px] font-black tracking-tight text-[var(--holo-text-strong)]">{current.label}</h2>
            <p className="text-[10px] text-[var(--holo-text-subtle)]">{current.hint}</p>
          </div>
        </div>

        {/* 主题外观：只管「界面长什么样」——主题配色 + 全屏歌词舞台 */}
        {section === "appearance" && (
          <div className="space-y-4 animate-fade-in">
            <HoloThemeSwitch value={visualTheme} onChange={onThemeChange} />

            {/* 明暗外观：三态固定宽度分段控件。
                独立于「主题配色」——配色决定色相，明暗决定底色深浅，
                两者可以自由组合（例如深空棱镜 + 深色）。 */}
            <div className="overflow-hidden rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)]/85 p-4">
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-sm font-bold text-[var(--holo-text-strong)]">明暗外观</h4>
                <span className="rounded-full bg-[var(--holo-surface-hover)] px-2 py-0.5 text-[9px] font-mono text-[var(--holo-text-subtle)]">
                  {colorScheme === "system" ? "AUTO" : colorScheme.toUpperCase()}
                </span>
              </div>
              <div className="flex gap-1 rounded-xl bg-[var(--holo-surface-hover)] p-1">
                {([
                  { id: "system", label: "跟随系统", Icon: MonitorSmartphone },
                  { id: "light", label: "浅色", Icon: Sun },
                  { id: "dark", label: "深色", Icon: Moon },
                ] as const).map(({ id, label, Icon }) => {
                  const active = colorScheme === id;
                  return (
                    <button
                      key={id}
                      onClick={() => onColorSchemeChange(id)}
                      aria-pressed={active}
                      className={`flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg text-[11.5px] font-semibold transition ${
                        active
                          ? "bg-[var(--holo-surface)] text-[var(--holo-red)] shadow-sm"
                          : "text-[var(--holo-text-muted)] hover:text-[var(--holo-text-strong)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-[var(--holo-text-subtle)]">
                {colorScheme === "system"
                  ? "系统切换深色时自动跟随；App 内不用手动改。"
                  : `已锁定${colorScheme === "dark" ? "深色" : "浅色"}，系统怎么切都不影响。`}
              </p>
            </div>

            <Alert tone="info" title="当前主题">
              正在使用 <b>{activeTheme.name}</b>（{activeTheme.description}）。主题仅影响界面配色，不改变任何音频数据。
            </Alert>

            {/* 沉浸歌词舞台定制（折叠卡片：默认紧凑收起，带有即时状态预览） */}
            <CollapsibleCard
              icon={MonitorPlay}
              title="全屏歌词舞台定制"
              desc="舞台场景总纲（背景 + 左视觉 + 动效三档 + 歌词性格）、歌词字号、双语译文与逐字染色"
              isOpen={stageConfigOpen}
              onToggle={() => setStageConfigOpen((v) => !v)}
              preview={
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-[var(--holo-surface-hover)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--holo-text-muted)]">
                    {SCENE_LIBRARY_GROUPS.flatMap((g) => g.items).find((s) => s.id === appSettings.stageScene)?.name ?? "自动"}场景
                  </span>
                  <span className="rounded bg-[var(--holo-surface-hover)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--holo-text-muted)]">
                    {{ on: "动", lite: "微", off: "静" }[appSettings.motionTier]}档动效
                  </span>
                  <span className="rounded bg-[var(--holo-surface-hover)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--holo-text-muted)]">
                    {{ photo: "动态照片", timemachine: "时光机", static: "静态封面" }[appSettings.stageBgMode]}背景
                  </span>
                  {Math.abs(appSettings.stageAnimSpeed - 1) > 0.01 && (
                    <span className="rounded bg-[var(--holo-surface-hover)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--holo-text-muted)]">
                      {appSettings.stageAnimSpeed < 1 ? "慢速" : "快速"}动效
                    </span>
                  )}
                  <span className="rounded bg-[var(--holo-surface-hover)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--holo-text-muted)]">
                    {["小", "标准", "大", "特大"][appSettings.stageLyricSize] ?? "标准"}字号
                  </span>
                </div>
              }
            >
              <LyricStageConfig
                scene={appSettings.stageScene}
                motionTier={appSettings.motionTier}
                animSpeed={appSettings.stageAnimSpeed}
                lyricSize={appSettings.stageLyricSize}
                showTranslation={appSettings.stageShowTranslation}
                wordFlow={appSettings.stageWordFlow}
                lyricWave={appSettings.stageLyricWave}
                /* 配色/形态是否「跟随场景」：选了具体 key 就不再跟随 */
                sceneColor={!appSettings.stageLyricColorKey || appSettings.stageLyricColorKey === "scene"}
                sceneFormOn={appSettings.lyricSceneForm}
                lyricColorKey={appSettings.stageLyricColorKey || "scene"}
                lyricFontKey={appSettings.stageLyricFont ?? ""}
                bgImage={appSettings.stageBgDataUrl}
                bgMotion={appSettings.stageBgMotion}
                bgMode={appSettings.stageBgMode}
                bgPreset={appSettings.stageBgPreset}
                bgIntensity={appSettings.stageBgIntensity}
                bgSpeed={appSettings.stageBgSpeed}
                bgLight={appSettings.stageBgLight}
                bgParticles={appSettings.stageBgParticles}
                bgFocusX={appSettings.stageBgFocusX}
                bgFocusY={appSettings.stageBgFocusY}
                bgContinueWhenPaused={appSettings.stageBgContinueWhenPaused}
                bgFileRef={stageBgFileRef}
                onScene={(v) => patchSettings({ stageScene: v })}
                onMotionTier={(v) => patchSettings({ motionTier: v })}
                onAnimSpeed={(v) => patchSettings({ stageAnimSpeed: v })}
                onLyricSize={(v) => patchSettings({ stageLyricSize: v })}
                onShowTranslation={(v) => patchSettings({ stageShowTranslation: v })}
                onWordFlow={(v) => patchSettings({ stageWordFlow: v })}
                onLyricWave={(v) => patchSettings({ stageLyricWave: v })}
                onSceneColor={(v) => patchSettings({ stageLyricColorKey: v ? "scene" : "cyan" })}
                onSceneForm={(v) => patchSettings({ lyricSceneForm: v })}
                onLyricColorKey={(k) => patchSettings({ stageLyricColorKey: k })}
                onLyricFontKey={(k) => patchSettings({ stageLyricFont: k })}
                onBgImage={(d) => {
                  patchSettings({ stageBgDataUrl: d, stageBgMode: d ? "photo" : "timemachine" });
                  // 云同步（P0 第 3 步）：背景图上云，清除时同步删除云端副本
                  getSyncManager().pushBgImages(
                    d ? [{ name: "歌词舞台背景", dataUrl: d, sortOrder: 0 }] : []
                  );
                }}
                onBgMotion={(v) => patchSettings({ stageBgMotion: v })}
                onBgMode={(v) => patchSettings({ stageBgMode: v })}
                onBgPreset={(v) => patchSettings({ stageBgPreset: v })}
                onBgIntensity={(v) => patchSettings({ stageBgIntensity: v })}
                onBgSpeed={(v) => patchSettings({ stageBgSpeed: v })}
                onBgLight={(v) => patchSettings({ stageBgLight: v })}
                onBgParticles={(v) => patchSettings({ stageBgParticles: v })}
                onBgFocus={(x, y) => patchSettings({ stageBgFocusX: x, stageBgFocusY: y })}
                onBgContinueWhenPaused={(v) => patchSettings({ stageBgContinueWhenPaused: v })}
              />
            </CollapsibleCard>
          </div>
        )}

        {/* 播放：只负责「声音怎么放」——音质 / 模式 / 倍速 / 定时 / 输出设备。
            歌词相关的一切都在「歌词」分区，网络与排障在「关于 · 排障」。 */}
        {section === "playback" && (
          <Surface className="animate-fade-in overflow-hidden">
            {/* 自动选档放在音质之上：先决定「谁来选」，再展示「选了什么」 */}
            <SettingRow
              icon={Waves}
              title="按网络自动选音质"
              desc="WiFi / 5G 用无损，4G 用 320k，弱网或省流量用 128k。手动选择音质会关闭自动"
            >
              <div className="flex justify-start sm:justify-end">
                <Toggle on={autoQuality} onChange={onAutoQuality} label="按网络自动选音质开关" />
              </div>
            </SettingRow>
            <SettingRow
              icon={Activity}
              title="默认音质"
              desc={autoQuality ? "当前由网络状况自动决定；手动选择将关闭自动" : "影响解析器拉取的直链规格"}
            >
              <div className="flex flex-wrap gap-1.5">
                {qualityCompact.map((q) => (
                  <button
                    key={q.value}
                    onClick={() => onQuality(q.value)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                      quality === q.value
                        ? "border-[var(--holo-red)] bg-[var(--holo-tint-8)] font-bold text-[var(--holo-red)]"
                        : "border-[var(--holo-border)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </SettingRow>
            {/* 播放模式：提供各模式特征说明，自适应移动端 2x2 网格与桌面端横排，彻底消除空白与换行挤压 */}
            <SettingRow
              icon={playMode === "heartbeat" ? HeartPulse : playMode === "shuffle" ? Shuffle : playMode === "single" ? Repeat1 : Repeat}
              title="播放模式"
              desc={
                playMode === "heartbeat"
                  ? "心动模式：基于你的红心收藏与听歌偏好，算法智能漫游推荐相似歌曲"
                  : playMode === "shuffle"
                    ? "随机播放：随机打乱当前播放队列次序，带给你意想不到的漫游体验"
                    : playMode === "single"
                      ? "单曲循环：反复循环播放当前这首单曲，适合沉浸单曲与专注精听"
                      : "顺序播放：按当前播放队列的排列次序依次循环播放全部曲目"
              }
            >
              <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-1.5 sm:justify-end">
                {[
                  { id: "order" as const, label: "顺序播放", icon: Repeat },
                  { id: "single" as const, label: "单曲循环", icon: Repeat1 },
                  { id: "shuffle" as const, label: "随机播放", icon: Shuffle },
                  { id: "heartbeat" as const, label: "心动模式", icon: HeartPulse },
                ].map((m) => {
                  const Icon = m.icon;
                  const active = playMode === m.id;
                  const isHb = m.id === "heartbeat";
                  return (
                    <button
                      key={m.id}
                       data-testid={`play-mode-${m.id}`}
                      type="button"
                      onClick={() => onPlayMode(m.id)}
                      aria-pressed={active}
                      title={PLAY_MODE[m.id]?.desc ?? m.label}
                      className={`flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] transition-all duration-150 ${
                        active
                          ? isHb
                            ? "border-rose-400 bg-rose-50 font-bold text-rose-600 shadow-2xs"
                            : "border-[var(--holo-red)] bg-[var(--holo-tint-8)] font-bold text-[var(--holo-red)] shadow-2xs"
                          : "border-[var(--holo-border)] bg-[var(--holo-surface)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)] hover:text-[var(--holo-text-strong)]"
                      }`}
                    >
                      <Icon className={`h-3.5 w-3.5 shrink-0 ${active && isHb ? "animate-pulse text-rose-500" : ""}`} />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </SettingRow>
            <SettingRow
              icon={Volume2}
              title={`音量 · ${Math.round(volume * 100)}%`}
              desc="调节系统主输出音量，或通过播放器静音按钮一键静音"
            >
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={volume}
                  onChange={(e) => onVolume(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[var(--holo-surface-hover)] accent-[var(--holo-red)]"
                  aria-label="音量"
                   data-testid="settings-volume"
                />
              </div>
            </SettingRow>
            <SettingRow icon={Gauge} title="播放倍速" desc="慢速精听 / 快速试听">
              <div className="flex flex-wrap gap-1.5">
                {[0.75, 1, 1.25, 1.5, 2].map((r) => (
                  <button
                    key={r}
                   data-testid={`playback-rate-${String(r).replace(".", "_")}`}
                    onClick={() => onPlaybackRate(r)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                      playbackRate === r
                        ? "border-[var(--holo-red)] bg-[var(--holo-tint-8)] font-bold text-[var(--holo-red)]"
                        : "border-[var(--holo-border)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
                    }`}
                  >
                    {r}x
                  </button>
                ))}
              </div>
            </SettingRow>
            <SettingRow
              icon={Waves}
              title="音效均衡器"
              desc={isNativeShell ? "当前 Android 原生播放器暂不支持均衡器预设" : EQ_PRESETS.find((p) => p.id === appSettings.eqPreset)?.hint ?? "三段均衡 · 切换即时生效"}
            >
              <div className="flex flex-wrap gap-1.5">
                {EQ_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => patchSettings({ eqPreset: p.id })}
                    title={p.hint}
                    aria-pressed={appSettings.eqPreset === p.id}
                    className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                      appSettings.eqPreset === p.id
                        ? "border-[var(--holo-red)] bg-[var(--holo-tint-8)] font-bold text-[var(--holo-red)]"
                        : "border-[var(--holo-border)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </SettingRow>
            <SettingRow
              icon={Repeat}
              title="播完自动续播"
              desc="队列最后一首结束后自动推荐 3 首相似歌曲接上；关闭则回到第一首顺序循环"
            >
              <div className="flex justify-start sm:justify-end">
                <Toggle
                  on={appSettings.autoContinue}
                  onChange={(v) => patchSettings({ autoContinue: v })}
                  label="播完自动续播开关"
                />
              </div>
            </SettingRow>
            <SettingRow icon={Moon} title="睡眠定时" desc="到时自动停止播放，伴你入睡">
              <div className="flex flex-wrap gap-1.5">
                {[0, 15, 30, 45, 60, 90].map((m) => (
                  <button
                    key={m}
                    onClick={() => onSleepMinutes(m)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                      sleepMinutes === m
                        ? "border-[var(--holo-red)] bg-[var(--holo-tint-8)] font-bold text-[var(--holo-red)]"
                        : "border-[var(--holo-border)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
                    }`}
                  >
                    {m === 0 ? "关闭" : `${m} 分钟`}
                  </button>
                ))}
              </div>
            </SettingRow>

            {/* 外接音频硬件输出与声卡选择 */}
            <SettingRow
              icon={Headphones}
              title="外接音频输出声卡"
              desc="支持将声音独立路由至外接 USB DAC 解码耳放、蓝牙耳机或音箱（需浏览器授权）"
            >
              {audioDevices.length > 0 ? (
                <div className="flex items-center gap-2">
                  <select
                    value={selectedSink}
                    onChange={async (e) => {
                      const id = e.target.value;
                      setSelectedSink(id);
                      if (onSetAudioSink) {
                        await onSetAudioSink(id);
                      }
                    }}
                    className="h-8 max-w-[240px] truncate rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2 text-xs text-[var(--holo-text-strong)] outline-none focus:border-[var(--holo-red)]"
                  >
                    <option value="default">默认系统主音频通道</option>
                    {audioDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <span className="text-[11px] text-[var(--holo-text-subtle)]">使用系统默认播放设备（支持蓝牙/耳机热插拔自动跟随）</span>
              )}
            </SettingRow>
          </Surface>
        )}

        {/* 歌词：只管「歌词怎么显示」——页面浮层开与关、桌面/跨应用小窗、全部外观细节。
            把这一整块从「播放」里拆出来，是因为它的心智模型和「声音怎么放」完全不同：
            用户想调歌词样式时会去「歌词」，想换音质时会去「播放」，互不干扰。 */}
        {section === "lyrics" && (
          <Surface className="animate-fade-in overflow-hidden">
            <SettingRow
              icon={Subtitles}
              title="页面悬浮歌词"
              desc="在当前页面之上浮一层动态歌词卡片，可拖动换位；关闭后页面内不再显示浮层"
            >
              <div className="flex items-center gap-3 justify-start sm:justify-end">
                <span className={`text-xs font-semibold ${floatingLyric ? "text-[var(--holo-red)]" : "text-[var(--holo-text-subtle)]"}`}>
                  {floatingLyric ? "已开启" : "已关闭"}
                </span>
                <Toggle on={floatingLyric} onChange={onToggleFloatingLyric} label="悬浮歌词开关" />
              </div>
            </SettingRow>

            {/* 两套悬浮互斥的说明：避免用户以为「开了跨应用，页面浮层为什么不亮了」 */}
            {appSettings.floating.overlayLyric && (
              <div className="border-b border-[var(--holo-border)] px-4 py-2.5">
                <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[10.5px] leading-relaxed text-amber-700">
                  <span className="mt-0.5 shrink-0">ℹ️</span>
                  <span>
                    已开启<b>跨应用歌词</b>，它同时负责 App 内和 App 外的歌词显示，
                    所以<b>页面悬浮歌词已自动让位</b>，不会两层叠在一起。
                    想让页面内单独用浮层，请先关掉「跨应用与后台 → 跨应用歌词」。
                  </span>
                </p>
              </div>
            )}

            {/* 桌面悬浮歌词与画中画定制（折叠卡片）。
                门槛必须包含 overlayLyric：安卓上开着跨应用歌词时页面浮层自动让位
                （floatingLyric 显示为关），若只认漂浮开关，桌面小窗的「不透明度 /
                底衬 / 字号」就整体消失 —— 用户反馈"悬浮透明度不可调"正是这个死角。 */}
            {floatingLyric || appSettings.floating.overlayLyric ? (
              <CollapsibleCard
                icon={Subtitles}
                title="悬浮歌词高级定制"
                desc="字体样式、逐字流转、动效景深、画中画小窗与移动端后台保活容错"
                isOpen={floatingConfigOpen}
                onToggle={() => setFloatingConfigOpen((v) => !v)}
                preview={
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-[var(--holo-surface-hover)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--holo-text-muted)]">
                      {floating.docPip ? "画中画" : "普通窗"}
                    </span>
                    <span className="rounded bg-[var(--holo-surface-hover)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--holo-text-muted)]">
                      {floating.mediaLyric ? `${floating.mediaLyricLines}行锁屏词` : "关锁屏词"}
                    </span>
                  </div>
                }
              >
                <FloatingLyricConfig value={floating} onChange={setFloating} />
              </CollapsibleCard>
            ) : (
              <div className="border-b border-[var(--holo-border)] px-4 py-3.5">
                <p className="flex items-center gap-2 text-[11px] text-[var(--holo-text-subtle)]">
                  <Subtitles className="h-3.5 w-3.5" />
                  开启上方「页面悬浮歌词」后，可在此定制字体、配色、背景与后台保活方式
                </p>
              </div>
            )}
          </Surface>
        )}

        {/* 音源与解析 */}
        {section === "source" && (
          <div className="animate-fade-in space-y-4">
            <Surface className="overflow-hidden">
              <SettingRow icon={Radio} title="解析策略" desc={strategy === "single" ? RESOLVE_STRATEGY.single.desc : RESOLVE_STRATEGY.auto.desc}>
                <SegmentedControl
                  value={strategy}
                  onChange={onStrategyChange}
                  options={[
                    { id: "single", label: RESOLVE_STRATEGY.single.label, icon: UserRound },
                    { id: "auto", label: RESOLVE_STRATEGY.auto.label, icon: Waves },
                  ]}
                />
              </SettingRow>
              <SettingRow icon={Waves} title="平台公开直链兜底" desc="自定义音源全部失败时，自动尝试平台公开通道">
                <div className="flex justify-start sm:justify-end">
                  <Toggle on={publicFallback} onChange={onPublicFallback} label="公开直链兜底开关" />
                </div>
              </SettingRow>
              <SettingRow icon={Code2} title="音源脚本管理" desc="导入 / 授权 / 测速 LX 兼容音源脚本">
                <div className="flex gap-1.5">
                  <button
                    onClick={onOpenHub}
                    className="holo-button rounded-lg bg-[var(--holo-fill)] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:brightness-110"
                  >
                    音源中枢
                  </button>
                  <button
                    onClick={onOpenBench}
                    className="rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 py-1.5 text-[11px] text-[var(--holo-text-muted)] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
                  >
                    试听台
                  </button>
                </div>
              </SettingRow>
              <SettingRow
                icon={Workflow}
                title="音源脚本最新版本"
                desc="查看并获取最新的外部源解析脚本与版本发布动态"
              >
                <a
                  href="https://zrcdy.dpdns.org/lx/vers.php"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="holo-button inline-flex items-center gap-1.5 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 py-1.5 text-[11px] font-semibold text-[var(--holo-text-strong)] shadow-2xs transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
                  title="点击在新窗口打开音源更新发布页"
                >
                  <span>查看最新版本</span>
                  <ExternalLink className="h-3 w-3 opacity-70" />
                </a>
              </SettingRow>
            </Surface>
            <Alert tone="info" title="提示">
              顶栏「音源」按钮可随时打开音源中枢；解析失败时点击播放器告警可查看详细诊断。
            </Alert>
          </div>
        )}

        {/* 账号与安全（聚合：个人资料/修改密码/身份状态/登录设备管理/管理员专用开关/注销账号与退出登录） */}
        {section === "account" && (
          <div className="animate-fade-in space-y-4">
            <Surface className="overflow-hidden">
              {/* 1. 身份状态与快速退出 */}
              <SettingRow
                icon={Shield}
                title="当前身份状态"
                desc={authUser ? `当前已登录账号：${authUser.username}` : "尚未登录，当前处于访客模式"}
              >
                {authUser ? (
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        authUser.isAdmin
                          ? "bg-amber-100 text-amber-800 border border-amber-300"
                          : "bg-emerald-100 text-emerald-800 border border-emerald-300"
                      }`}
                    >
                      {authUser.isAdmin ? "👑 超级管理员" : "🌟 注册会员"}
                    </span>
                    {onLogout && (
                      <button
                        onClick={onLogout}
                         data-testid="settings-logout"
                        className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-600 transition hover:bg-rose-100"
                      >
                        <LogOut className="h-3 w-3" />
                        <span>退出登录</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    onClick={onOpenAuth}
                     data-testid="settings-login"
                    className="holo-button rounded-lg bg-[var(--holo-fill)] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:brightness-110"
                  >
                    立即登录 / 注册
                  </button>
                )}
              </SettingRow>

              {/* 2. 个人资料昵称修改 */}
              <SettingRow icon={UserRound} title="个人昵称" desc="展示在个人中心与专属雷达标题中">
                <div className="flex gap-1.5">
                  <input
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    maxLength={12}
                    placeholder="输入昵称"
                    className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2.5 text-[12px] outline-none focus:border-[var(--holo-red)]"
                  />
                  <button
                    onClick={() => onNicknameChange(draftName.trim() || "音乐旅人")}
                     data-testid="save-nickname"
                    className="rounded-lg bg-[var(--holo-fill)] px-3 text-[11px] font-semibold text-white transition hover:brightness-110"
                  >
                    保存昵称
                  </button>
                </div>
              </SettingRow>

              {/* 3. 修改密码面板（抽屉折叠式收拢，保持界面清爽） */}
              {authUser && (
                <div className="border-t border-[var(--holo-border)]">
                  <button
                    type="button"
                    onClick={() => setPwdPanelOpen((v) => !v)}
                    className="flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-black/[0.02]"
                    aria-expanded={pwdPanelOpen}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--holo-tint-9)] text-[var(--holo-red)]">
                        <KeyRound className="h-3.5 w-3.5" />
                      </span>
                      <div>
                        <span className="text-[13px] font-semibold text-[var(--holo-text-strong)]">安全修改密码</span>
                        <p className="text-[10px] text-[var(--holo-text-subtle)]">定期更新密码保护个人收藏与歌单数据</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--holo-text-subtle)]">
                      <span className="hidden sm:inline">{pwdPanelOpen ? "收起" : "展开"}</span>
                      <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${pwdPanelOpen ? "rotate-180" : ""}`} />
                    </div>
                  </button>
                  {pwdPanelOpen && (
                    <div className="border-t border-[var(--holo-border)] bg-[var(--holo-surface-sunken)]/40 p-4 animate-fade-in">
                      {pwdMsg && (
                        <div
                          className={`mb-3 flex items-center gap-1.5 rounded-xl border p-2 text-xs ${
                            pwdMsg.type === "ok"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-rose-200 bg-rose-50 text-rose-700"
                          }`}
                        >
                          {pwdMsg.type === "ok" ? <Check className="h-3.5 w-3.5" /> : null}
                          <span>{pwdMsg.text}</span>
                        </div>
                      )}
                      <form onSubmit={handleChangePassword} className="space-y-2.5 max-w-sm">
                        <div>
                          <label className="mb-1 block text-[10px] font-medium text-[var(--holo-text-subtle)]">原密码</label>
                          <input
                            type="password"
                            value={oldPassword}
                            onChange={(e) => setOldPassword(e.target.value)}
                            placeholder="请输入旧密码"
                            className="h-8 w-full rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2.5 text-xs outline-none focus:border-[var(--holo-red)]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[10px] font-medium text-[var(--holo-text-subtle)]">新密码</label>
                          <input
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="至少 6 位新密码"
                            className="h-8 w-full rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2.5 text-xs outline-none focus:border-[var(--holo-red)]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={pwdSubmitting}
                          className="rounded-lg bg-[var(--holo-fill)] px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
                        >
                          {pwdSubmitting ? "正在更新…" : "确认修改密码"}
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              )}

              {/* 4. 账号找回：一次性恢复码、密保问题、管理员临时重置链接 */}
              {authUser && !isAppRuntime && (
                <AccountRecoveryPanel userId={authUser.id} />
              )}

              {/* 5. 登录设备管理 */}
              <div className="border-t border-[var(--holo-border)] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Laptop className="h-4 w-4 text-[var(--holo-text-muted)]" />
                    <span className="text-xs font-bold text-[var(--holo-text-strong)]">已登录设备与会话</span>
                  </div>
                  <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    当前设备已受信任
                  </span>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between rounded-xl bg-[var(--holo-surface-sunken)] p-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--holo-surface)] shadow-2xs border border-[var(--holo-border)]">
                        <Smartphone className="h-4 w-4 text-[var(--holo-text-muted)]" />
                      </div>
                      <div>
                        <p className="font-semibold text-[var(--holo-text-strong)]">当前浏览器客户端</p>
                        <p className="text-[10px] text-[var(--holo-text-subtle)]">HTTP-Only 安全凭证 · 7 天无操作自动刷新</p>
                      </div>
                    </div>
                    <span className="text-[10px] text-[var(--holo-text-muted)]">本机在线</span>
                  </div>
                </div>
              </div>


              {/* 7. 注销账号危险区域 */}
              {authUser && (
                <div className="border-t border-rose-100 bg-rose-50/30 p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-rose-700 flex items-center gap-1.5">
                        <Trash2 className="h-3.5 w-3.5" /> 危险操作：注销账号
                      </p>
                      <p className="text-[10px] text-rose-500/80 mt-0.5">
                        注销后将永久清除当前用户的个人自建歌单、收藏与播放足迹，此操作不可逆。
                      </p>
                    </div>
                    <button
                      onClick={() => setShowDeleteModal(true)}
                      className="rounded-lg border border-rose-300 bg-[var(--holo-surface)] px-3 py-1.5 text-[11px] font-semibold text-rose-600 shadow-2xs transition hover:bg-rose-50"
                    >
                      注销账号
                    </button>
                  </div>
                </div>
              )}
            </Surface>

            {/* 注销账号确认弹层 */}
            {showDeleteModal && (
              <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
                <div className="w-full max-w-sm rounded-2xl bg-[var(--holo-surface)] p-5 shadow-2xl ring-1 ring-black/5">
                  <div className="flex items-center gap-2 text-rose-600 mb-2">
                    <AlertTriangle className="h-5 w-5" />
                    <h3 className="font-bold text-sm">确认注销您的账号？</h3>
                  </div>
                  <p className="text-xs text-[var(--holo-text-muted)] mb-3 leading-relaxed">
                    为了防止误操作，请输入您的当前登录密码进行最终身份核验。执行后，您的账号及相关歌单将被彻底销毁。
                  </p>
                  {deleteMsg && (
                    <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">
                      {deleteMsg}
                    </div>
                  )}
                  <form onSubmit={handleDeleteAccount} className="space-y-3">
                    <input
                      type="password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="请输入当前密码以确认"
                      className="h-8 w-full rounded-lg border border-[var(--holo-border)] px-2.5 text-xs outline-none focus:border-rose-500"
                    />
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowDeleteModal(false);
                          setDeletePassword("");
                          setDeleteMsg(null);
                        }}
                        className="rounded-lg border border-[var(--holo-border)] px-3 py-1.5 text-xs text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)]"
                      >
                        取消
                      </button>
                      <button
                        type="submit"
                        disabled={deleteSubmitting}
                        className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                      >
                        {deleteSubmitting ? "正在注销..." : "确认永久注销"}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 关于 · 数据流 */}
        {/* 关于 · 排障：版本说明 + 数据流 + 启动地址。
            启动地址属于「连不上时怎么救」的技术项，放在这里而不是播放设置里，
            避免用户在日常调音质时误触、也避免它抢占视觉重心。 */}
        {section === "about" && (
          <div className="animate-fade-in space-y-4">
            <Surface className="overflow-hidden">
              <CollapsibleCard
                icon={Server}
                title="启动地址（连不上时来这里）"
                desc="App 打开时连接的服务地址；服务器换 IP 或隧道域名变了导致白屏时，改这里就能救回来，无需重装 App"
                preview={
                  <span className="rounded-full bg-[var(--holo-surface-hover)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--holo-text-muted)]">
                    {appSettings.serverUrl ? appSettings.serverUrl : "跟随内置"}
                  </span>
                }
                isOpen={serverUrlOpen}
                onToggle={() => setServerUrlOpen((v) => !v)}
              >
                <div className="flex flex-col gap-1.5 px-4 pb-3">
                  <div className="flex items-center gap-1.5">
                    <input
                      value={serverUrlDraft}
                      onChange={(e) => {
                        setServerUrlDraft(e.target.value);
                        setServerUrlMsg(null);
                      }}
                      placeholder="留空 = 跟随 App 内置地址"
                      spellCheck={false}
                      className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2 text-xs text-[var(--holo-text-strong)] outline-none focus:border-[var(--holo-red)]"
                    />
                    <button
                      onClick={applyServerUrl}
                      className="h-8 shrink-0 rounded-lg bg-[var(--holo-fill)] px-3 text-[11px] font-bold text-white transition hover:opacity-90"
                    >
                      保存并重启
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {["192.168.0.195:3001", "https://92f0a37.r2.cpolar.top"].map((preset) => (
                      <button
                        key={preset}
                        onClick={() => {
                          setServerUrlDraft(preset);
                          setServerUrlMsg(null);
                        }}
                        className="rounded-full border border-[var(--holo-border)] px-2 py-0.5 text-[10px] text-[var(--holo-text-muted)] transition hover:border-[var(--holo-border)]"
                      >
                        {preset}
                      </button>
                    ))}
                    <span className="text-[10px] text-[var(--holo-text-subtle)]">
                      {isNativeShell ? "当前运行在安卓 App 内" : "当前运行在浏览器内（此项一般无需修改）"}
                    </span>
                  </div>
                  {serverUrlMsg && (
                    <p
                      className={`text-[10px] leading-relaxed ${
                        serverUrlMsg.type === "ok" ? "text-emerald-600" : "text-rose-500"
                      }`}
                    >
                      {serverUrlMsg.text}
                    </p>
                  )}
                </div>
              </CollapsibleCard>
            </Surface>

            {/* 本地数据备份：App 内收藏与歌单只存在本机，系统清数据就没了，
                这里给一个能导出成文件的出口，换机或清缓存后可自行恢复。 */}
            {isNativeShell ? <Surface className="overflow-hidden">
              <CollapsibleCard
                icon={DatabaseBackup}
                title="本地数据备份与恢复"
                desc="收藏、自建歌单与播放历史只保存在本机。导出成 JSON 文件留存，换手机或清理应用数据后可一键恢复"
                preview={
                  <span className="rounded-full bg-[var(--holo-surface-hover)] px-1.5 py-0.5 text-[9px] text-[var(--holo-text-muted)]">
                    JSON 文件
                  </span>
                }
                isOpen={backupOpen}
                onToggle={() => setBackupOpen((v) => !v)}
              >
                <div className="flex flex-col gap-2 px-4 pb-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={exportBackup}
                      className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--holo-fill)] px-3 text-[11px] font-bold text-white transition hover:opacity-90"
                    >
                      <Download className="h-3.5 w-3.5" />
                      导出备份
                    </button>
                    <button
                      onClick={() => restoreInputRef.current?.click()}
                      className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 text-[11px] font-bold text-[var(--holo-text-strong)] transition hover:border-[var(--holo-border)]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      恢复备份
                    </button>
                  </div>
                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      // 清空 value，否则连续选同一个文件不会再触发 change
                      e.target.value = "";
                      if (file) void restoreBackup(file);
                    }}
                  />
                  <p className="text-[10px] leading-relaxed text-[var(--holo-text-subtle)]">
                    恢复采用合并模式：不会删除现在已有的收藏与歌单，重名歌单会各自保留。
                  </p>
                  {backupMsg && (
                    <p
                      className={`text-[10px] leading-relaxed ${
                        backupMsg.type === "ok" ? "text-emerald-600" : "text-rose-500"
                      }`}
                    >
                      {backupMsg.text}
                    </p>
                  )}
                </div>
              </CollapsibleCard>
            </Surface> : <Surface className="p-4 text-xs text-[var(--holo-text-muted)]">
              网页版收藏、歌单与历史保存在登录账号的服务器数据库中。请由站点管理员备份数据库；本机 JSON 备份用于 Android 本地个人库。
            </Surface>}

            {/* 运行诊断：采集/解析失败的端侧账本。
                用户反馈「有时取不到歌曲资料」时，没有这份记录只能靠口述复现；
                有它就能看出到底是哪个平台、哪个通道、失败几次。 */}
            <Surface className="overflow-hidden">
              <CollapsibleCard
                icon={Activity}
                title="运行诊断（取不到歌曲资料时导出这个）"
                desc="记录最近 200 次搜索/榜单/解析尝试的端点、状态码与耗时。导出为 JSON 不含歌单、账号与完整直链"
                preview={
                  <span className="rounded-full bg-[var(--holo-surface-hover)] px-1.5 py-0.5 text-[9px] text-[var(--holo-text-muted)]">
                    最近 200 条
                  </span>
                }
                isOpen={diagOpen}
                onToggle={() => setDiagOpen((v) => !v)}
              >
                <div className="flex flex-col gap-2 px-4 pb-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={exportDiagnostics}
                      className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--holo-fill)] px-3 text-[11px] font-bold text-white transition hover:opacity-90"
                    >
                      <Download className="h-3.5 w-3.5" />
                      导出诊断
                    </button>
                    <button
                      onClick={async () => {
                        const { clearLedger } = await import("@/lib/diagnosticLedger");
                        clearLedger();
                        setDiagMsg({ type: "ok", text: "诊断记录已清空" });
                      }}
                      className="flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 text-[11px] font-bold text-[var(--holo-text-strong)] transition hover:border-[var(--holo-border)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      清空
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={async () => {
                        const { clearCatalogCache } = await import("@/lib/catalogCache");
                        const { clearResolveCache } = await import("@/lib/resolveCache");
                        clearCatalogCache();
                        clearResolveCache();
                        setDiagMsg({ type: "ok", text: "目录与解析缓存已清除，下次进入将重新拉取" });
                      }}
                      className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 text-[11px] font-bold text-[var(--holo-text-strong)] transition hover:border-[var(--holo-border)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      清除目录缓存
                    </button>
                  </div>
                  <p className="text-[10px] leading-relaxed text-[var(--holo-text-subtle)]">
                    播放失败或搜索空白时，先导出这份记录，能直接定位是平台接口还是直链通道出了问题。
                  </p>
                  {diagMsg && (
                    <p
                      className={`text-[10px] leading-relaxed ${
                        diagMsg.type === "ok" ? "text-emerald-600" : "text-rose-500"
                      }`}
                    >
                      {diagMsg.text}
                    </p>
                  )}
                </div>
              </CollapsibleCard>
            </Surface>

            <Surface tone="accent" className="p-4">
              <SectionHeader icon={Workflow} title="Holo 数据流" className="mb-3" />
              <ol className="space-y-2">
                {DATA_FLOW_STEPS.map((s) => (
                  <li key={s.step} className="flex gap-2.5">
                    <span className="mt-0.5 shrink-0 font-mono text-[10px] font-bold text-[var(--holo-red)]">{s.step}</span>
                    <span className="min-w-0">
                      <span className="block text-[11px] font-semibold text-[var(--holo-text-strong)]">{s.label}</span>
                      <span className="block text-[10px] leading-relaxed text-[var(--holo-text-subtle)]">{s.desc}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </Surface>

            {/* 默认初始化配置：一键回到出厂状态 + 导出清单。
                「恢复默认」只重置本机偏好，不动收藏 / 歌单 / 历史 ——
                那些是用户数据不是配置，清掉等于数据丢失。 */}
            <Surface className="overflow-hidden">
              <CollapsibleCard
                icon={Settings2}
                title="默认初始化配置"
                desc="出厂设定清单：把本机偏好一键恢复到预设值，或导出清单供部署核对"
                preview={
                  <span className="rounded-full bg-[var(--holo-surface-hover)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--holo-text-muted)]">
                    {Object.keys(DEFAULT_CONFIG.client).length + Object.keys(DEFAULT_CONFIG.floating).length} 项
                  </span>
                }
                isOpen={defaultConfigOpen}
                onToggle={() => setDefaultConfigOpen((v) => !v)}
              >
                <div className="flex flex-col gap-2 px-4 pb-3">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={restoreDefaults}
                      data-testid="settings-restore-defaults"
                      className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 text-[11px] font-bold text-[var(--holo-text-strong)] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      恢复默认设置
                    </button>
                    <button
                      onClick={exportDefaults}
                      className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 text-[11px] font-bold text-[var(--holo-text-strong)] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      导出默认清单
                    </button>
                  </div>
                  <p className="text-[10px] leading-relaxed text-[var(--holo-text-subtle)]">
                    恢复默认只影响本机偏好（主题 / 播放 / 歌词 / 音源策略），收藏、歌单与播放历史不受影响；
                    安卓壳的启动地址也会保留，避免 App 连不上服务器。
                  </p>
                  {defaultConfigMsg && (
                    <p
                      className={`text-[10px] leading-relaxed ${
                        defaultConfigMsg.type === "ok" ? "text-emerald-600" : "text-rose-500"
                      }`}
                    >
                      {defaultConfigMsg.text}
                    </p>
                  )}
                </div>
              </CollapsibleCard>
            </Surface>

            <Surface className="p-4">
              <SectionHeader icon={Info} title="关于 Music Holo" className="mb-2" />
              <p className="text-[11px] leading-relaxed text-[var(--holo-text-muted)]">
                跨平台音源解析 + WebGL 3D 实时动态声浪渲染：一个搜索入口连接多平台目录，保留平台原生曲目 ID，
                由已授权音源解析临时直链，交给统一播放器与空间声场引擎。所有偏好、收藏与历史仅保存在本机浏览器，不上传任何服务器。
              </p>
            </Surface>
          </div>
        )}
      </div>
    </div>
  );
}

function ShieldCheckDot() {
  return <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />;
}
