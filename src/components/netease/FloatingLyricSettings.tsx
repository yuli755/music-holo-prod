"use client";

/**
 * 悬浮歌词与歌词页配置面板（设置中心 · 播放与歌词）
 * ------------------------------------------------------------------
 * 设计约束（按需求）：
 *  - 配置全部集中在设置中心，播放器与悬浮窗不再各自弹面板；
 *  - 移动端寸土寸金，一律「图标优先 + 悬浮提示(title/aria-label)」，
 *    只在空间充足的桌面端补一行小字说明。
 */

import React from "react";
import {
  AlignJustify,
  AlignLeft,
  AppWindow,
  Disc3,
  Eye,
  Focus,
  Galaxy,
  ImagePlus,
  Languages,
  Layers,
  Leaf,
  Lock,
  Minus,
  MonitorPlay,
  Moon,
  Orbit,
  Palette,
  PictureInPicture2,
  Plus,
  Radio,
  Rows3,
  ScrollText,
  SignalLow,
  Sparkles,
  AudioLines,
  SquareStack,
  Trash2,
  Type,
  Telescope,
  Waves,
  WrapText,
  ChevronDown,
} from "lucide-react";
import {
  FLOATING_BG_STYLES,
  FLOATING_COLOR_STYLES,
  FLOATING_FONT_OPTIONS,
  FLOATING_MODE_OPTIONS,
  type FloatingLyricBg,
  type FloatingLyricColor,
  type FloatingLyricFont,
  type FloatingLyricMode,
  type FloatingLyricSettings,
} from "@/lib/floatingLyric";
import { SCENE_LIBRARY_GROUPS } from "./LyricScene";
import { LYRIC_SCENES, sceneForm, type LyricSceneId } from "@/lib/lyricScene";
import type { StageLyricColorKey, StageLyricFontKey } from "@/lib/settings";
import { requestNativeOverlayPermission } from "@/hooks/useNativeBackground";

/** 安卓 App 壳内才显示「跨应用悬浮歌词」开关；浏览器里是纯 no-op，摆出来只会误导 */
function useIsNativeAndroid(): boolean {
  const [isNative, setIsNative] = React.useState(false);
  React.useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const mod = await import("@capacitor/core");
        if (alive) setIsNative(!!mod?.Capacitor?.isNativePlatform?.());
      } catch {
        /* 非原生 */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  return isNative;
}

/** 舞台歌词色板展示顺序（与 LyricStage 里消费的色板一致） */
const STAGE_COLOR_ORDER = ["cyan", "crimson", "gold", "aurora", "white", "violet", "emerald", "sunset"] as const;

/** 压缩本地图片到指定长边并转 dataURL（>6MB 原图用，防 localStorage 膨胀） */
async function compressImageToDataUrl(file: File, maxEdge: number): Promise<string> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    return canvas.toDataURL("image/jpeg", 0.86);
  } catch {
    return "";
  }
}

/** 场景选择项的图标（用户一眼能读懂的心情/风格） */
const SCENE_ICON: Record<LyricSceneId, React.ElementType> = {
  auto: Sparkles,
  pure: ScrollText,
  orbit: Orbit,
  tape: Radio,
  nebula: Telescope,
};

const MODE_ICON: Record<FloatingLyricMode, React.ElementType> = {
  single: AlignJustify,
  dual: Rows3,
  multi: ScrollText,
  translation: Languages,
};

const BG_ICON: Record<FloatingLyricBg, React.ElementType> = {
  transparent: Eye,
  glass: SquareStack,
  dark: Layers,
  pure: Palette,
  neon: Palette,
  cyber: Palette,
};

/**
 * 后台单曲失败后的自动跳过间隔候选。
 * 为什么需要这个开关：移动端页面被系统冻结时，定时器会被「立即触发」，
 * 若仍按前台的 600ms 跳歌，整队列会在用户看不见的时候飞快空转掉（每首都得重新解析 + 拉流）。
 * 0 = 不自动跳过，直接如实报错，便于排查。
 */
const BACK_KEEP_ALIVE_SKIP_OPTIONS = [
  { sec: 15, label: "15 秒", desc: "跳过稍积极，适合网络不稳但歌曲大多可播的场景" },
  { sec: 30, label: "30 秒", desc: "默认 · 兼顾「自动续播」与「不在后台空转烧流量」" },
  { sec: 60, label: "60 秒", desc: "保守，尽量让当前曲目自己恢复，适合长时间后台收听" },
  { sec: 0, label: "不跳过", desc: "失败即停并报错，不消耗流量去试下一首（排查问题时推荐）" },
] as const;

/** 分组标题：图标 + 名称，桌面端带一句说明 */
function GroupLabel({
  icon: Icon,
  title,
  desc,
}: {
  icon: React.ElementType;
  title: string;
  desc?: string;
}) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <Icon className="h-3.5 w-3.5 text-[var(--holo-text-subtle)]" />
      <span className="text-[12px] font-semibold text-[var(--holo-text-strong)]">{title}</span>
      {desc && <span className="hidden text-[10px] text-[var(--holo-text-subtle)] sm:inline">· {desc}</span>}
    </div>
  );
}

/** 图标胶囊按钮：图标 + 悬浮提示（移动端不占字宽） */
function IconChip({
  active,
  onClick,
  icon: Icon,
  label,
  hint,
  swatch,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ElementType;
  label: string;
  hint?: string;
  /** 三色板（场景的结构色 / 辅色 / 高光色），让「色彩丰富度」在设置里可预览 */
  swatch?: [string, string, string];
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={hint ? `${label} · ${hint}` : label}
      aria-label={label}
      aria-pressed={active}
      className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] transition ${
        active
          ? "border-[var(--holo-red)] bg-[var(--holo-tint-9)] font-bold text-[var(--holo-red)] shadow-2xs"
          : "border-[var(--holo-border)] bg-[var(--holo-surface)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)] hover:text-[var(--holo-text-strong)]"
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{label}</span>
      {swatch && (
        <span className="flex items-center gap-0.5" aria-hidden="true">
          {swatch.map((c) => (
            <span key={c} className="h-2 w-2 rounded-full ring-1 ring-black/10" style={{ background: c }} />
          ))}
        </span>
      )}
    </button>
  );
}

/** 开关胶囊：图标 + 状态点，文字仅在桌面端出现 */
function IconToggle({
  on,
  onChange,
  icon: Icon,
  label,
  hint,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  icon: React.ElementType;
  label: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={hint ? `${label} · ${hint}` : label}
      onClick={() => onChange(!on)}
      className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[11px] transition ${
        on
          ? "border-[var(--holo-red)] bg-[var(--holo-tint-9)] font-semibold text-[var(--holo-red)]"
          : "border-[var(--holo-border)] text-[var(--holo-text-subtle)] hover:border-[var(--holo-border)]"
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="hidden md:inline">{label}</span>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${on ? "bg-[var(--holo-red)]" : "bg-[var(--holo-surface-hover)]"}`} />
    </button>
  );
}

/**
 * 跨应用悬浮歌词开关（仅安卓 App 内可见）
 * ------------------------------------------------------------------
 * 这个权限的特殊性：Android 不允许弹窗申请「显示在其他应用上层」，
 * 只能把用户送到系统设置页手动打开。所以交互做成两段：
 *   1. 用户点开开关 → 先查权限
 *   2. 没有权限 → 提示确认后直达系统授权页；授权完成回来即可生效
 * 浏览器 / PWA 不显示这一项（原生桥不存在，点了没有任何反馈）。
 */
function OverlayLyricToggle({
  value,
  onChange,
}: {
  value: FloatingLyricSettings;
  onChange: <K extends keyof FloatingLyricSettings>(k: K, v: FloatingLyricSettings[K]) => void;
}) {
  const isNative = useIsNativeAndroid();
  if (!isNative) return null;
  return (
    <div className="contents">
      <IconToggle
        on={value.overlayLyric}
        onChange={(v) => {
          onChange("overlayLyric", v);
          if (v) {
            window.setTimeout(() => {
              if (window.confirm("跨应用悬浮歌词需要「显示在其他应用上层」权限。\n现在去系统设置里打开吗？（Music Holo → 允许悬浮窗）")) {
                void requestNativeOverlayPermission();
              }
            }, 0);
          }
        }}
        icon={AppWindow}
        label="跨应用歌词"
        hint="在微信 / 桌面等其它应用之上盖一层歌词小窗（安卓 App 专属，需要悬浮窗权限）"
      />

      {/* 小窗只有开着才有意义：关着时把定制项收起来，避免一排点了没反应的按钮 */}
      {value.overlayLyric && (
        <div className="mt-2 w-full space-y-2.5 rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface-sunken)] p-2.5">
          <p className="flex items-center gap-1.5 text-[10px] text-[var(--holo-text-subtle)]">
            <AppWindow className="h-3 w-3" />
            桌面小窗样式（小窗上点一下出工具条，⚙ 里可直接改配色/字号/透明度；
            刚开窗会自动演示一次。改动实时同步回这里，位置也会被记住）
          </p>

          {/* 不透明度 */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[var(--holo-text-muted)]">不透明度</span>
              <span className="font-mono text-[10px] text-[var(--holo-text-subtle)]">{value.overlayAlpha ?? 100}%</span>
            </div>
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={value.overlayAlpha ?? 100}
              onChange={(e) => onChange("overlayAlpha", Number(e.target.value))}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[var(--holo-surface-hover)] accent-[var(--holo-red)]"
              aria-label="桌面小窗不透明度"
            />
            <p className="mt-1 text-[9.5px] leading-relaxed text-[var(--holo-text-subtle)]">
              调低让小窗更不碍眼；最低 20%，再低就看不清了。
              不想回 App 也能改：小窗工具条 ⚙ 设置里有同款滑块，拖完这里会跟着动
            </p>
          </div>

          {/* 背景底衬 */}
          <div>
            <span className="mb-1 block text-[11px] font-semibold text-[var(--holo-text-muted)]">背景底衬</span>
            <div className="flex flex-wrap gap-1.5">
              {([
                { v: 0 as const, label: "无底色", hint: "最干净，深色壁纸上好看" },
                { v: 1 as const, label: "半透明", hint: "任何壁纸上都读得清" },
                { v: 2 as const, label: "圆角胶囊", hint: "最清晰，浅色壁纸首选" },
              ] as const).map((opt) => {
                const active = (value.overlayBg ?? 0) === opt.v;
                return (
                  <button
                    key={opt.v}
                    type="button"
                    onClick={() => onChange("overlayBg", opt.v)}
                    title={opt.hint}
                    className={`rounded-full border px-2.5 py-1 text-[10.5px] transition ${
                      active
                        ? "border-[var(--holo-red)] bg-[var(--holo-tint-8)] font-bold text-[var(--holo-red)]"
                        : "border-[var(--holo-border)] bg-[var(--holo-surface)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 位置锁定 */}
          <label className="flex cursor-pointer items-start gap-2">
            <input
              type="checkbox"
              checked={value.overlayLock ?? false}
              onChange={(e) => onChange("overlayLock", e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-[var(--holo-red)]"
            />
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold text-[var(--holo-text-muted)]">锁定位置</span>
              <span className="block text-[9.5px] leading-relaxed text-[var(--holo-text-subtle)]">
                开着时拖动无效，且触摸直接穿透到下面的应用 —— 不会挡住微信/桌面的操作
                （网易云桌面歌词同样用「外部命令解锁」）。要重新解锁请回这里取消勾选
              </span>
            </span>
          </label>

          {/* 小窗播放控制 */}
          <label className="flex cursor-pointer items-start gap-2">
            <input
              type="checkbox"
              checked={value.overlayControls ?? false}
              onChange={(e) => onChange("overlayControls", e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-[var(--holo-red)]"
            />
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold text-[var(--holo-text-muted)]">
                小窗播放控制
              </span>
              <span className="block text-[9.5px] leading-relaxed text-[var(--holo-text-subtle)]">
                开启后小窗底部常驻一排「上一首 / 播放暂停 / 下一首」等按钮
                （关着时轻点小窗也会浮现，包括 ⚙ 设置）。
                对标网易云桌面歌词的切歌按钮，在别的应用里也能直接切歌。
                开启「锁定位置」后按钮会一起失效（触摸已穿透）
              </span>
            </span>
          </label>
        </div>
      )}
    </div>
  );
}

/** 字体选择胶囊：示例字用真实字体栈预览（所见即所得），触控目标 ≥32px */
function FontChip({

  active,
  onClick,
  label,
  sample,
  hint,
  family,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  /** 胶囊里的预览字（用该字体真实渲染） */
  sample: string;
  hint?: string;
  /** 真实字体栈（「跟随场景」胶囊不传，用默认字体） */
  family?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={hint ? `${label} · ${hint}` : label}
      aria-label={label}
      aria-pressed={active}
      className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 transition ${
        active
          ? "border-[var(--holo-red)] bg-[var(--holo-tint-9)] text-[var(--holo-red)]"
          : "border-[var(--holo-border)] bg-[var(--holo-surface)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
      }`}
    >
      <span className="text-[15px] font-bold leading-none" style={{ fontFamily: family }}>
        {sample}
      </span>
      <span className="text-[11px] font-semibold">{label}</span>
    </button>
  );
}

/**
 * 面板内的可折叠分区
 * ------------------------------------------------------------------
 * 悬浮歌词定制项有近 30 个，全摊开是一面墙。按使用频率分三档收纳：
 * 高频（外观）与关键（跨应用/常驻）默认展开，低频动效默认折起。
 * 分区头本身是按钮：整行可点、有展开态色标与旋转箭头，手机上
 * 触控高度 ≥44px 视觉等效（8px 图标胶囊 + 上下 12px 内边距）。
 */
function SectionFold({
  icon,
  title,
  desc,
  open,
  onToggle,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  desc: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const Icon = icon;
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] shadow-[0_1px_3px_rgba(30,32,60,0.04)]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left transition hover:bg-[var(--holo-surface-sunken)]"
      >
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
            open
              ? "bg-[var(--holo-tint-10)] text-[var(--holo-red)]"
              : "bg-[var(--holo-surface-hover)] text-[var(--holo-text-subtle)]"
          }`}
        >
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-bold text-[var(--holo-text-strong)]">{title}</span>
          <span className="block truncate text-[10.5px] text-[var(--holo-text-subtle)]">{desc}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--holo-text-subtle)] transition-transform duration-300 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {open && <div className="space-y-4 border-t border-[var(--holo-border)] px-3.5 pb-4 pt-3.5">{children}</div>}
    </div>
  );
}

/** 悬浮歌词美学配置 */
export function FloatingLyricConfig({
  value,
  onChange,
}: {
  value: FloatingLyricSettings;
  onChange: <K extends keyof FloatingLyricSettings>(k: K, v: FloatingLyricSettings[K]) => void;
}) {
  /**
   * 折叠状态（设置中心「美观展示 + 可折叠隐藏」需求）：
   *  - 外观、跨应用与后台：一个决定"看起来什么样"、一个决定"切走之后
   *    还在不在"，都属于高频/关键路径，默认展开；
   *  - 动效与显示细节：9 个低频开关，默认折起，不再糊成一整面墙。
   * 收起时分区头显示实时摘要，不用展开也能确认当前配置。
   */
  const [fold, setFold] = React.useState({ look: true, motion: false, cross: true });
  const toggleFold = (k: "look" | "motion" | "cross") => setFold((s) => ({ ...s, [k]: !s[k] }));

  /* 摘要里的 label 一律可选链取：用户 localStorage 里可能存着旧版本
   * 遗留的 id（后来改名或删掉了），直接索引会 undefined.label 崩整页。 */
  const lookSummary = [
    FLOATING_MODE_OPTIONS.find((m) => m.id === value.mode)?.label,
    FLOATING_FONT_OPTIONS[value.fontFamily]?.label,
    FLOATING_COLOR_STYLES[value.color]?.label,
    FLOATING_BG_STYLES[value.bgStyle]?.label,
    `${value.fontSize}px`,
  ]
    .filter(Boolean)
    .join(" · ");

  const MOTION_ONES = [
    value.wordFlow,
    value.lineFade,
    value.depthOfField,
    value.sceneFx,
    value.idleFade,
    value.docPip,
    value.wordWrap,
    value.textStroke,
    value.locked,
  ];
  const motionOnCount = MOTION_ONES.filter(Boolean).length;
  const motionSummary = motionOnCount === 0 ? "全部关闭" : `${motionOnCount}/${MOTION_ONES.length} 项已开启`;

  const isNative = useIsNativeAndroid();
  const crossParts = [
    value.autoPip ? "自动小窗" : null,
    value.mediaLyric ? `锁屏词 ${value.mediaLyricLines} 行` : "锁屏词关",
    value.mobileKeepAlive ? "后台保活" : null,
    isNative && value.overlayLyric ? "跨应用词" : null,
  ].filter(Boolean);
  const crossSummary = crossParts.length ? crossParts.join(" · ") : "全关（切走就看不到歌词了）";

  return (
    <div className="space-y-3 border-b border-[var(--holo-border)] px-4 py-4">
      {/* 高频：长什么样 */}
      <SectionFold icon={Palette} title="外观 · 排版配色" desc={lookSummary} open={fold.look} onToggle={() => toggleFold("look")}>
      {/* 排版模式 */}
      <div>
        <GroupLabel icon={Rows3} title="排版模式" desc="决定悬浮窗显示几行" />
        <div className="flex flex-wrap gap-1.5">
          {FLOATING_MODE_OPTIONS.map((m) => (
            <IconChip
              key={m.id}
              active={value.mode === m.id}
              onClick={() => onChange("mode", m.id)}
              icon={MODE_ICON[m.id]}
              label={m.label}
              hint={m.desc}
            />
          ))}
        </div>
      </div>

      {/* 艺术字体：与舞台配置同款 FontChip，预览字用真实字体渲染（所见即所得） */}
      <div>
        <GroupLabel icon={Type} title="歌词字体" desc="艺术化排版字形 · 预览即实际效果" />
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(FLOATING_FONT_OPTIONS) as FloatingLyricFont[]).map((f) => (
            <FontChip
              key={f}
              active={value.fontFamily === f}
              onClick={() => onChange("fontFamily", f)}
              label={FLOATING_FONT_OPTIONS[f].label}
              sample={FLOATING_FONT_OPTIONS[f].label.slice(0, 1)}
              hint={FLOATING_FONT_OPTIONS[f].desc}
              family={FLOATING_FONT_OPTIONS[f].family}
            />
          ))}
        </div>
      </div>

      {/* 文字配色 */}
      <div>
        <GroupLabel icon={Palette} title="全息配色" desc="文字渐变与辉光" />
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(FLOATING_COLOR_STYLES) as FloatingLyricColor[]).map((c) => {
            const style = FLOATING_COLOR_STYLES[c];
            const active = value.color === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => onChange("color", c)}
                title={style.label}
                aria-label={style.label}
                aria-pressed={active}
                className={`flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                  active ? "border-[var(--holo-red)] bg-[var(--holo-tint-7)]" : "border-[var(--holo-border)] hover:border-[var(--holo-border)]"
                }`}
              >
                <span
                  className="h-4 w-4 rounded-full"
                  style={{ background: style.preview, boxShadow: `0 0 8px ${style.glow}` }}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* 背景材质 */}
      <div>
        <GroupLabel icon={Layers} title="背景材质" desc="纯透明到霓虹奢华" />
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(FLOATING_BG_STYLES) as FloatingLyricBg[]).map((b) => (
            <IconChip
              key={b}
              active={value.bgStyle === b}
              onClick={() => onChange("bgStyle", b)}
              icon={BG_ICON[b]}
              label={FLOATING_BG_STYLES[b].label}
              hint={FLOATING_BG_STYLES[b].desc}
            />
          ))}
        </div>
      </div>

      {/* 字号与底色深度 */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <GroupLabel icon={Type} title="字号" />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChange("fontSize", Math.max(14, value.fontSize - 2))}
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--holo-surface-hover)] text-[var(--holo-text-muted)] transition hover:bg-[var(--holo-surface-hover)]"
              title="减小字号"
              aria-label="减小字号"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <input
              type="range"
              min={14}
              max={36}
              step={2}
              value={value.fontSize}
              onChange={(e) => onChange("fontSize", Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-[var(--holo-surface-hover)] accent-[var(--holo-red)]"
              aria-label={`字号 ${value.fontSize} 像素`}
            />
            <button
              type="button"
              onClick={() => onChange("fontSize", Math.min(36, value.fontSize + 2))}
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--holo-surface-hover)] text-[var(--holo-text-muted)] transition hover:bg-[var(--holo-surface-hover)]"
              title="增大字号"
              aria-label="增大字号"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <span className="w-9 shrink-0 text-right font-mono text-[10px] text-[var(--holo-text-subtle)]">{value.fontSize}px</span>
          </div>
        </div>

        <div>
          <GroupLabel icon={Eye} title="背景深度" desc="0 = 完全透明，不遮挡下方内容" />
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={value.opacity}
              onChange={(e) => onChange("opacity", Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-[var(--holo-surface-hover)] accent-[var(--holo-red)]"
              aria-label="背景不透明度，0 为完全透明"
            />
            <span className="w-14 shrink-0 text-right font-mono text-[10px] text-[var(--holo-text-subtle)]">
              {value.opacity === 0 ? "纯透" : `${Math.round(value.opacity * 100)}%`}
            </span>
          </div>
        </div>
      </div>
      </SectionFold>

      {/* 低频：显示细节与动效（默认折起） */}
      <SectionFold icon={Sparkles} title="动效与显示细节" desc={motionSummary} open={fold.motion} onToggle={() => toggleFold("motion")}>
      {/* 逐字染色 + 动效 + 排版细节 */}
      <div>
        <GroupLabel icon={Sparkles} title="逐字染色与动效" desc="随播放上色、换行淡入淡出、景深、闲置隐去" />
        <div className="flex flex-wrap gap-1.5">
          <IconToggle
            on={value.wordFlow}
            onChange={(v) => onChange("wordFlow", v)}
            icon={Sparkles}
            label="逐字流转"
            hint="随播放逐字从暗色翻成主题亮色；有逐字歌词用精确时间轴，没有则按行时长逐字推算"
          />
          <IconToggle
            on={value.lineFade}
            onChange={(v) => onChange("lineFade", v)}
            icon={Waves}
            label="滚动跟随"
            hint="换行时整列歌词平滑上滑一行，旧句滑出、新句滑入（网易云桌面歌词手感）；关闭则瞬间跳行"
          />
          <IconToggle
            on={value.depthOfField}
            onChange={(v) => onChange("depthOfField", v)}
            icon={Focus}
            label="主次分明"
            hint="非当前句降低透明度做主次区分，歌词始终清晰不虚化"
          />
          <IconToggle
            on={value.sceneFx}
            onChange={(v) => onChange("sceneFx", v)}
            icon={Waves}
            label="氛围粒子"
            hint="把歌词页选中的场景氛围同步到卡片与小窗（粒子轻量呈现）"
          />
          <IconToggle
            on={value.idleFade}
            onChange={(v) => onChange("idleFade", v)}
            icon={Moon}
            label="闲置淡出"
            hint="约 7 秒无交互且歌词未换行时整块退到背景，指针一动立刻恢复"
          />
          <IconToggle
            on={value.docPip}
            onChange={(v) => onChange("docPip", v)}
            icon={AppWindow}
            label="DOM 悬浮窗"
            hint="跨应用小窗优先用文档画中画，真实渲染滚动跟随与逐字染色；关闭则始终用画布小窗"
          />
          <IconToggle
            on={value.wordWrap}
            onChange={(v) => onChange("wordWrap", v)}
            icon={WrapText}
            label="智能换行"
            hint="长句自动折行，避免被截断"
          />
          <IconToggle
            on={value.textStroke}
            onChange={(v) => onChange("textStroke", v)}
            icon={AlignLeft}
            label="清晰描边"
            hint="浅色壁纸下也能看清歌词"
          />
          <IconToggle
            on={value.locked}
            onChange={(v) => onChange("locked", v)}
            icon={Lock}
            label="锁定位置"
            hint="锁定后点击穿透，按 Esc 解锁"
          />
        </div>
      </div>
      </SectionFold>

      {/* 关键：切走之后还在不在（默认展开） */}
      <SectionFold icon={PictureInPicture2} title="跨应用与后台" desc={crossSummary} open={fold.cross} onToggle={() => toggleFold("cross")}>
      {/* 跨应用显示方式 */}
      <div>
        <GroupLabel icon={PictureInPicture2} title="切走之后还想看歌词" desc="画中画小窗、锁屏通知栏歌词、后台保活与跨应用悬浮词" />
        <div className="flex flex-wrap gap-1.5">
          <IconToggle
            on={value.autoPip}
            onChange={(v) => onChange("autoPip", v)}
            icon={PictureInPicture2}
            label="后台小窗"
            hint="切到其他应用时自动进入系统画中画，歌词跨应用常驻"
          />
          <IconToggle
            on={value.mediaLyric}
            onChange={(v) => onChange("mediaLyric", v)}
            icon={MonitorPlay}
            label="锁屏歌词"
            hint="把当前歌词同步到系统媒体控件（手机锁屏 / 通知栏 / 桌面媒体面板）"
          />
          <IconToggle
            on={value.mobileKeepAlive}
            onChange={(v) => onChange("mobileKeepAlive", v)}
            icon={Radio}
            label="后台保活"
            hint="开一道近乎无声的静音音频会话，让息屏 / 切到微信后不被系统冻结，音乐继续播、锁屏歌词继续滚。确认耳机里没有细微底噪再关"
          />
          <OverlayLyricToggle value={value} onChange={onChange} />
        </div>
        {/* 常驻影响说明（网易云做法：把「关掉会怎样」直接写在面板里，不藏进悬停） */}
        <ul className="mt-1.5 space-y-0.5 text-[10px] leading-relaxed text-[var(--holo-text-subtle)]">
          <li>· 关闭「后台小窗」：切到微信后歌词只在通知栏/锁屏可见，屏幕上方不再悬浮</li>
          <li>· 关闭「锁屏歌词」：系统媒体控件退化成普通播放条，息屏看不到歌词</li>
          <li>· 关闭「后台保活」：息屏约 1–2 分钟后可能被系统冻结，音乐与歌词一起停</li>
        </ul>
      </div>

      {/* 移动端后台策略：媒体歌词行数 + 后台失败跳过间隔 */}
      <div>
        <GroupLabel
          icon={SignalLow}
          title="移动端后台策略"
          desc="息屏 / 跨应用之后的显示与容错行为"
        />
        <div className="space-y-2.5">
          {/* 媒体通知歌词行数 */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11.5px] text-[var(--holo-text-muted)]">锁屏歌词行数</span>
            {([1, 2] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onChange("mediaLyricLines", n)}
                title={
                  n === 1
                    ? "只显示当前句 · 通知栏最紧凑"
                    : "当前句 + 下一句预告 · 系统媒体控件只有三级文本位，两行是信息量上限"
                }
                aria-label={n === 1 ? "锁屏歌词单行" : "锁屏歌词双行"}
                aria-pressed={value.mediaLyricLines === n}
                className={`h-8 rounded-lg border px-2.5 text-[11.5px] transition ${
                  value.mediaLyricLines === n
                    ? "border-[var(--holo-red)] bg-[var(--holo-tint-9)] font-bold text-[var(--holo-red)]"
                    : "border-[var(--holo-border)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
                }`}
              >
                {n} 行
              </button>
            ))}
            <span className="hidden text-[10px] text-[var(--holo-text-subtle)] sm:inline">
              · 两行会带出下一句，微信聊天时下拉通知栏也能跟上
            </span>
          </div>

          {/* 后台自动跳过间隔 */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11.5px] text-[var(--holo-text-muted)]">后台失败跳过</span>
            {BACK_KEEP_ALIVE_SKIP_OPTIONS.map((o) => (
              <button
                key={o.sec}
                type="button"
                onClick={() => onChange("autoSkipSec", o.sec)}
                title={o.desc}
                aria-label={`后台失败跳过 ${o.label}`}
                aria-pressed={value.autoSkipSec === o.sec}
                className={`h-8 rounded-lg border px-2.5 text-[11.5px] transition ${
                  value.autoSkipSec === o.sec
                    ? "border-[var(--holo-red)] bg-[var(--holo-tint-9)] font-bold text-[var(--holo-red)]"
                    : "border-[var(--holo-border)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
                }`}
              >
                {o.label}
              </button>
            ))}
            <span className="hidden text-[10px] text-[var(--holo-text-subtle)] sm:inline">
              · 页面被系统冻结时定时器会被立即触发，不节流会让整队列在你看不见时静默空转
            </span>
          </div>
        </div>
      </div>
      </SectionFold>
    </div>
  );
}

/** 全屏歌词页（舞台）配置：场景 = 总纲（一名多用：背景 + 左视觉 + 动效预算 + 歌词性格） */
export function LyricStageConfig({
  scene,
  motionTier,
  animSpeed,
  lyricSize,
  showTranslation,
  wordFlow,
  lyricWave,
  sceneColor,
  sceneFormOn,
  lyricColorKey,
  lyricFontKey,
  bgFileRef,
  onScene,
  onMotionTier,
  onAnimSpeed,
  onLyricSize,
  onShowTranslation,
  onWordFlow,
  onLyricWave,
  onSceneColor,
  onSceneForm,
  onLyricColorKey,
  onLyricFontKey,
  bgImage,
  bgMotion,
  bgMode,
  bgPreset,
  bgIntensity,
  bgSpeed,
  bgLight,
  bgParticles,
  bgFocusX,
  bgFocusY,
  bgContinueWhenPaused,
  onBgImage,
  onBgMotion,
  onBgMode,
  onBgPreset,
  onBgIntensity,
  onBgSpeed,
  onBgLight,
  onBgParticles,
  onBgFocus,
  onBgContinueWhenPaused,
}: {
  /** 舞台场景总纲（auto = 按曲名歌手线索启发式匹配） */
  scene: LyricSceneId;
  /** 装饰动效三档：on 场景默认 / lite 微档（动画放慢）/ off 静档（零循环动画） */
  motionTier: "on" | "lite" | "off";
  /** 动效速度倍率 0.5~2（1 = 标准） */
  animSpeed: number;
  lyricSize: number;
  showTranslation: boolean;
  /** 逐字颜色流转（当前行随播放逐字上色） */
  wordFlow: boolean;
  /** 随歌曲波动：当前句随真实频谱律动 */
  lyricWave: boolean;
  /** 歌词配色是否跟随场景高光双色 */
  sceneColor: boolean;
  /** 歌词形态（字体/字距/字重/强调/入场）是否跟随场景 */
  sceneFormOn: boolean;
  /** 舞台歌词配色自选："scene" = 跟随场景（默认），其余为强制指定色板 key */
  lyricColorKey: import("@/lib/settings").StageLyricColorKey;
  /** 舞台歌词字体自选："" = 跟随场景形态字体，其余为字体栈 key */
  lyricFontKey: import("@/lib/settings").StageLyricFontKey | "";
  /** 隐藏 file input 的 ref（由外层持有，保证重复选择同一文件也能触发 onChange） */
  bgFileRef: React.RefObject<HTMLInputElement | null>;
  /** 自定义歌词背景图（dataURL，空 = 未设置） */
  bgImage: string;
  /** 自定义背景是否播放 Ken Burns 缓推动画 */
  bgMotion: boolean;
  /** 动态背景模式：photo 动态照片 / timemachine 时光机 / static 静态封面 */
  bgMode: "photo" | "timemachine" | "static";
  /** 动态照片运动方式：breathe / drift / parallax / orbit */
  bgPreset: "breathe" | "drift" | "parallax" | "orbit";
  /** 运动强度 0.1~1 */
  bgIntensity: number;
  /** 背景运动速度倍率 0.5~2 */
  bgSpeed: number;
  /** 光晕流动开关 */
  bgLight: boolean;
  /** 粒子漂浮开关 */
  bgParticles: boolean;
  /** 焦点坐标 0~100 */
  bgFocusX: number;
  bgFocusY: number;
  /** 暂停歌曲时背景是否继续运动 */
  bgContinueWhenPaused: boolean;
  onScene: (s: LyricSceneId) => void;
  onMotionTier: (t: "on" | "lite" | "off") => void;
  onAnimSpeed: (v: number) => void;
  onLyricSize: (n: number) => void;
  onShowTranslation: (v: boolean) => void;
  onWordFlow: (v: boolean) => void;
  onLyricWave: (v: boolean) => void;
  onSceneColor: (v: boolean) => void;
  onSceneForm: (v: boolean) => void;
  /** 切换舞台歌词配色（"scene" = 回到跟随场景） */
  onLyricColorKey: (k: import("@/lib/settings").StageLyricColorKey) => void;
  /** 切换舞台歌词字体（"" = 回到跟随场景形态） */
  onLyricFontKey: (k: import("@/lib/settings").StageLyricFontKey | "") => void;
  /** 选择本地图片（已压缩转 dataURL；传空串 = 清除） */
  onBgImage: (dataUrl: string) => void;
  onBgMotion: (v: boolean) => void;
  onBgMode: (m: "photo" | "timemachine" | "static") => void;
  onBgPreset: (p: "breathe" | "drift" | "parallax" | "orbit") => void;
  onBgIntensity: (v: number) => void;
  onBgSpeed: (v: number) => void;
  onBgLight: (v: boolean) => void;
  onBgParticles: (v: boolean) => void;
  onBgFocus: (x: number, y: number) => void;
  onBgContinueWhenPaused: (v: boolean) => void;
}) {
  // 当前场景绑定的文字形态名（auto 不预览，避免误导）
  const formName = scene !== "auto" ? sceneForm(LYRIC_SCENES[scene as Exclude<LyricSceneId, "auto">]).name : null;
  /** 动效三档 */
  const MOTION_TIERS = [
    { id: "on" as const, label: "动", icon: AudioLines, hint: "场景默认 · 播放时整页最多 1 组装饰动画" },
    { id: "lite" as const, label: "微", icon: SignalLow, hint: "循环动画放慢约 2 倍周期，更省电" },
    { id: "off" as const, label: "静", icon: Minus, hint: "零循环动画（含粒子/3D），只保留切换过渡" },
  ];
  return (
    <div className="space-y-4 border-b border-[var(--holo-border)] px-4 py-4">
      <div>
        <GroupLabel
          icon={Palette}
          title="舞台场景（总纲）"
          desc="换一个场景 = 一次性换掉整面舞台：背景层 + 左视觉 + 动效预算 + 歌词配色/字体，胶囊右侧圆点即该场景色板"
        />
        <div className="space-y-2.5">
          {SCENE_LIBRARY_GROUPS.map((group) => (
            <div key={group.categoryName}>
              <div className="mb-1 flex items-center gap-1.5">
                <span className="text-[10px] font-bold text-[var(--holo-text-strong)]">{group.categoryName}</span>
                <span className="text-[9px] text-[var(--holo-text-subtle)]">· {group.categoryHint}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {group.items.map((s) => (
                  <IconChip
                    key={s.id}
                    active={scene === s.id}
                    onClick={() => onScene(s.id)}
                    icon={SCENE_ICON[s.id]}
                    label={s.name}
                    hint={s.hint}
                    swatch={s.swatch}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2.5">
          <GroupLabel
            icon={SignalLow}
            title="装饰动效"
            desc="全场统一硬开关：叠加在场景动效预算之上；系统「减少动态效果」开启时自动按静档处理"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {MOTION_TIERS.map((t) => (
              <IconChip
                key={t.id}
                active={motionTier === t.id}
                onClick={() => onMotionTier(t.id)}
                icon={t.icon}
                label={`${t.label}档动效`}
                hint={t.hint}
              />
            ))}
            <IconToggle
              on={sceneColor}
              onChange={onSceneColor}
              icon={Palette}
              label="场景配色"
              hint="卡拉OK 逐字染色与光晕跟随所选场景的高光双色；关闭则用全局主题色"
            />
            <IconToggle
              on={sceneFormOn}
              onChange={onSceneForm}
              icon={Type}
              label="场景形态"
              hint="整页歌词的文字性格跟随场景：字体 / 字距 / 字重 / 当前句强调 / 入场动效；关闭则回退默认排版"
            />
          </div>
          {/* 动效速度：所有循环动画（场景核心 / 背景元件 / 3D 视觉）统一变速 */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {[
              { v: 0.7, label: "慢速" },
              { v: 1, label: "标准" },
              { v: 1.4, label: "快速" },
            ].map((o) => (
              <button
                key={o.v}
                type="button"
                onClick={() => onAnimSpeed(o.v)}
                title={`动效速度：${o.label}（×${o.v}）`}
                aria-pressed={Math.abs(animSpeed - o.v) < 0.01}
                className={`flex h-7 items-center rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                  Math.abs(animSpeed - o.v) < 0.01
                    ? "border-[var(--holo-red)] bg-[var(--holo-tint-9)] text-[var(--holo-red)]"
                    : "border-[var(--holo-border)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
                }`}
              >
                {o.label}
              </button>
            ))}
            <span className="text-[10px] text-[var(--holo-text-subtle)]">动效速度：循环动画 / 3D 转速统一倍率（微档再自动放慢）</span>
          </div>
          <div className="mt-3">
            <GroupLabel
              icon={MonitorPlay}
              title="动态背景模型"
              desc="背景来源与运动方式独立于舞台场景：动态照片持续运动、时光机随播放切换场景、静态封面手动降级"
            />
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "photo" as const, icon: ImagePlus, label: "动态照片" },
                { id: "timemachine" as const, icon: Telescope, label: "时光机" },
                { id: "static" as const, icon: SquareStack, label: "静态封面" },
              ].map((m) => (
                <IconChip
                  key={m.id}
                  active={bgMode === m.id}
                  onClick={() => onBgMode(m.id)}
                  icon={m.icon}
                  label={m.label}
                  hint={m.id === "photo" ? "上传图片持续运动" : m.id === "timemachine" ? "随播放时间切换场景" : "背景不运动"}
                />
              ))}
              <IconToggle
                on={bgContinueWhenPaused}
                onChange={onBgContinueWhenPaused}
                icon={Waves}
                label="暂停仍运动"
                hint="暂停歌曲时背景默认继续缓慢运动，符合 22 号稿；关闭则冻结"
              />
            </div>
            <div className="mt-2.5">
              <GroupLabel icon={MonitorPlay} title="运动方式" desc="同一张照片，四种生命感" />
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: "breathe" as const, icon: MonitorPlay, label: "呼吸" },
                  { id: "drift" as const, icon: Waves, label: "漫游" },
                  { id: "parallax" as const, icon: Layers, label: "视差" },
                  { id: "orbit" as const, icon: Orbit, label: "环绕" },
                ].map((m) => (
                  <IconChip
                    key={m.id}
                    active={bgPreset === m.id}
                    onClick={() => onBgPreset(m.id)}
                    icon={m.icon}
                    label={m.label}
                    hint={m.id === "breathe" ? "自然舒缓" : m.id === "drift" ? "镜头漂移" : m.id === "parallax" ? "前后分层" : "轻微环绕"}
                  />
                ))}
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span className="text-[10px] text-[var(--holo-text-subtle)]">运动强度</span>
              {[
                { v: 0.35, label: "弱" },
                { v: 0.6, label: "标准" },
                { v: 0.95, label: "强" },
              ].map((o) => (
                <button
                  key={o.v}
                  type="button"
                  onClick={() => onBgIntensity(o.v)}
                  title={`运动强度：${o.label}（${Math.round(o.v * 100)}%）`}
                  aria-pressed={Math.abs(bgIntensity - o.v) < 0.01}
                  className={`flex h-7 items-center rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                    Math.abs(bgIntensity - o.v) < 0.01
                      ? "border-[var(--holo-red)] bg-[var(--holo-tint-9)] text-[var(--holo-red)]"
                      : "border-[var(--holo-border)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
                  }`}
                >
                  {o.label}
                </button>
              ))}
              <span className="ml-2 text-[10px] text-[var(--holo-text-subtle)]">背景速度</span>
              {[
                { v: 0.7, label: "慢" },
                { v: 1, label: "标准" },
                { v: 1.4, label: "快" },
              ].map((o) => (
                <button
                  key={o.v}
                  type="button"
                  onClick={() => onBgSpeed(o.v)}
                  title={`背景速度：${o.label}（×${o.v}）`}
                  aria-pressed={Math.abs(bgSpeed - o.v) < 0.01}
                  className={`flex h-7 items-center rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                    Math.abs(bgSpeed - o.v) < 0.01
                      ? "border-[var(--holo-red)] bg-[var(--holo-tint-9)] text-[var(--holo-red)]"
                      : "border-[var(--holo-border)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
                  }`}
                >
                  {o.label}
                </button>
              ))}
              <IconToggle
                on={bgLight}
                onChange={onBgLight}
                icon={Sparkles}
                label="光晕流动"
                hint="动态照片上的暖光与青光缓慢流动"
              />
              <IconToggle
                on={bgParticles}
                onChange={onBgParticles}
                icon={Focus}
                label="粒子漂浮"
                hint="动态照片上的细微颗粒与漂浮点"
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span className="text-[10px] text-[var(--holo-text-subtle)]">焦点</span>
              <label className="flex items-center gap-1.5 text-[10px] text-[var(--holo-text-subtle)]">
                X
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={bgFocusX}
                  onChange={(e) => onBgFocus(Number(e.target.value), bgFocusY)}
                  aria-label="背景焦点 X"
                  className="h-1 w-24 accent-[var(--holo-red)]"
                />
                {bgFocusX}
              </label>
              <label className="flex items-center gap-1.5 text-[10px] text-[var(--holo-text-subtle)]">
                Y
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={bgFocusY}
                  onChange={(e) => onBgFocus(bgFocusX, Number(e.target.value))}
                  aria-label="背景焦点 Y"
                  className="h-1 w-24 accent-[var(--holo-red)]"
                />
                {bgFocusY}
              </label>
            </div>
          </div>
        </div>
        <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--holo-text-subtle)]">
          场景同时作用于全屏歌词页、悬浮卡片与文档小窗；左视觉由场景自带（星轨全息 → 3D 声核 / 深空星云 → 星河 / 暖金磁带 → 黑胶），不再单独配置。
          舞台的歌词配色与字体默认跟随场景，也可在下方「歌词配色 / 歌词字体」永久自选。
          {scene === "auto"
            ? "当前为自动匹配（按曲名歌手线索粗猜），点一款即可固定。"
            : `当前：${SCENE_LIBRARY_GROUPS.flatMap((g) => g.items).find((s) => s.id === scene)?.hint ?? ""}`}
          {sceneFormOn && scene !== "auto" ? ` 文字性格「${formName}」。` : ""}
        </p>
        {/* 舞台歌词字体：默认跟场景形态，也可全场景统一自选（只换字形，字距/字重/入场仍由场景给出） */}
        <div className="mt-2.5">
          <GroupLabel icon={Type} title="歌词字体" desc="默认跟随场景形态字体（楷体诗韵/星穹辽阔…）；自选后全场景统一。均为系统字体栈，零加载" />
          <div className="flex flex-wrap gap-1.5">
            <FontChip
              active={lyricFontKey === ""}
              onClick={() => onLyricFontKey("")}
              label="跟随场景"
              sample="场"
              hint={`当前场景默认${sceneFormOn && formName ? `「${formName}」` : "字体"}，切换场景自动跟随`}
            />
            {(Object.keys(FLOATING_FONT_OPTIONS) as Array<keyof typeof FLOATING_FONT_OPTIONS>).map((k) => (
              <FontChip
                key={k}
                active={lyricFontKey === k}
                onClick={() => onLyricFontKey(k)}
                label={FLOATING_FONT_OPTIONS[k].label}
                sample={FLOATING_FONT_OPTIONS[k].label.slice(0, 1)}
                hint={FLOATING_FONT_OPTIONS[k].desc}
                family={FLOATING_FONT_OPTIONS[k].family}
              />
            ))}
          </div>
        </div>
        {/* 舞台歌词配色：默认跟场景双色，也可从浮窗同款色板里强制指定 */}
        <div className="mt-2.5">
          <GroupLabel icon={Palette} title="歌词配色" desc="默认用所选场景的卡拉OK 双色与光晕；点任意色卡即强制自选，再点「跟随场景」恢复" />
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onLyricColorKey("scene")}
              title="跟随场景：卡拉OK 逐字渐变与光晕用所选场景的高光双色"
              aria-pressed={lyricColorKey === "scene"}
              className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                lyricColorKey === "scene"
                  ? "border-[var(--holo-red)] bg-[var(--holo-tint-9)] text-[var(--holo-red)]"
                  : "border-[var(--holo-border)] text-[var(--holo-text-muted)] hover:border-[var(--holo-border)]"
              }`}
            >
              <span
                className="h-4 w-4 rounded-full ring-1 ring-black/10"
                style={{
                  background:
                    scene !== "auto"
                      ? `linear-gradient(135deg, ${LYRIC_SCENES[scene as Exclude<LyricSceneId, "auto">].flow.from}, ${LYRIC_SCENES[scene as Exclude<LyricSceneId, "auto">].flow.to})`
                      : "linear-gradient(135deg, #c20c0c, #ffffff)",
                }}
              />
              跟随场景
            </button>
            {STAGE_COLOR_ORDER.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => onLyricColorKey(k)}
                title={`${FLOATING_COLOR_STYLES[k].label}：强制舞台歌词使用该配色（逐字渐变 + 光晕）`}
                aria-label={`歌词配色 ${FLOATING_COLOR_STYLES[k].label}`}
                aria-pressed={lyricColorKey === k}
                className={`h-9 w-9 rounded-lg border transition ${
                  lyricColorKey === k ? "border-[var(--holo-red)] ring-2 ring-[color-mix(in_srgb,var(--holo-red)_35%,transparent)]" : "border-[var(--holo-border)] hover:border-[var(--holo-border)]"
                }`}
              >
                <span
                  className="mx-auto block h-4 w-4 rounded-full ring-1 ring-black/10"
                  style={{ background: `linear-gradient(135deg, ${FLOATING_COLOR_STYLES[k].solid}, ${FLOATING_COLOR_STYLES[k].preview})` }}
                />
              </button>
            ))}
          </div>
        </div>
        {/* 自定义歌词背景：上传本地图片 → 铺满舞台作歌词背景，支持 Ken Burns 缓推动画 */}
        <div className="mt-2.5">
          <GroupLabel
            icon={ImagePlus}
            title="自定义歌词背景"
            desc="上传一张本地图片铺满歌词页舞台；在此之上仍保留场景左视觉与歌词压暗层"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={bgFileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                // >6MB 的原图先压缩到长边 1920 再转 dataURL，控制 localStorage 体积
                const maxBytes = 6 * 1024 * 1024;
                if (file.size > maxBytes) {
                  compressImageToDataUrl(file, 1920).then((d) => onBgImage(d));
                } else {
                  const reader = new FileReader();
                  reader.onload = () => onBgImage(typeof reader.result === "string" ? reader.result : "");
                  reader.readAsDataURL(file);
                }
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => bgFileRef.current?.click()}
              className="flex h-7 items-center gap-1 rounded-lg border border-[var(--holo-border)] px-2.5 text-[11px] font-semibold text-[var(--holo-text-muted)] transition hover:border-[var(--holo-border)]"
              title="选择本地图片作为歌词背景（建议横图）"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              上传背景图
            </button>
            {bgImage ? (
              <>
                <span
                  className="h-7 w-12 overflow-hidden rounded-md ring-1 ring-black/10"
                  style={{ backgroundImage: `url(${bgImage})`, backgroundSize: "cover", backgroundPosition: "center" }}
                  title="当前背景图预览"
                />
                <IconToggle
                  on={bgMotion}
                  onChange={onBgMotion}
                  icon={MonitorPlay}
                  label="镜头缓推"
                  hint="Ken Burns 式缓推拉 + 漂移，让背景图「活」起来；关闭则静态展示"
                />
                <button
                  type="button"
                  onClick={() => onBgImage("")}
                  className="flex h-7 items-center gap-1 rounded-lg border border-[var(--holo-border)] px-2.5 text-[11px] font-semibold text-[var(--holo-text-muted)] transition hover:border-[var(--holo-red)]/45 hover:text-[var(--holo-red)]"
                  title="移除自定义背景图，恢复场景默认背景"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  清除
                </button>
              </>
            ) : (
              <span className="text-[10px] text-[var(--holo-text-subtle)]">未设置 · 舞台使用当前场景默认背景</span>
            )}
          </div>
        </div>
      </div>
      <div>
        <GroupLabel icon={Type} title="歌词页字号" desc="同时作用于全屏舞台与悬浮窗" />
        <div className="flex flex-wrap items-center gap-1.5">
          {["小", "标准", "大", "特大"].map((label, i) => (
            <button
              key={label}
              type="button"
              onClick={() => onLyricSize(i)}
              title={`字号：${label}`}
              aria-label={`歌词字号 ${label}`}
              aria-pressed={lyricSize === i}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border text-[13px] font-bold transition ${
                lyricSize === i
                  ? "border-[var(--holo-red)] bg-[var(--holo-tint-9)] text-[var(--holo-red)]"
                  : "border-[var(--holo-border)] text-[var(--holo-text-subtle)] hover:border-[var(--holo-border)]"
              }`}
              style={{ fontSize: `${12 + i * 3}px` }}
            >
              曲
            </button>
          ))}
          <IconToggle
            on={showTranslation}
            onChange={onShowTranslation}
            icon={Languages}
            label="双语译文"
            hint="显示歌词译文行"
          />
          <IconToggle
            on={wordFlow}
            onChange={onWordFlow}
            icon={Sparkles}
            label="逐字流转"
            hint="当前行随播放逐字从暗色翻成主题亮色"
          />
        </div>
      </div>
      <div>
        <GroupLabel
          icon={AudioLines}
          title="歌词动态与海报"
          desc="随歌曲波动：仅当前句随真实频谱律动（低频上浮缩放 / 中频光晕呼吸 / 高频提亮），无任何附加装饰；静档动效下自动停用"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <IconToggle
            on={lyricWave}
            onChange={onLyricWave}
            icon={AudioLines}
            label="随歌曲波动"
            hint="当前句随真实频谱律动（低频缩放 / 中频光晕 / 高频提亮）"
          />
          <span className="text-[10px] text-[var(--holo-text-subtle)]">歌词海报：歌词页右上角「导出」按钮 → 当前句 + 场景配色 1080×1440 分享图，本地生成 PNG</span>
        </div>
      </div>
    </div>
  );
}
