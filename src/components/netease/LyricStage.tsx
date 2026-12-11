"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import HoloErrorBoundary from "@/components/HoloErrorBoundary";
import CommentsPanel from "./CommentsPanel";
import HoloImage from "./HoloImage";
import StageQueueSheet from "./StageQueueSheet";
import TrackActionSheet from "./TrackActionSheet";
import QualitySourceSheet from "./QualitySourceSheet";
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Repeat1,
  Shuffle,
  HeartPulse,
  Heart,
  Loader2,
  MessageSquare,
  ListMusic,
  ScrollText,
  Settings2,
  ImageDown,
  Loader,
  Disc3,
  Image as ImageIcon,
  AlignLeft,
  MoreHorizontal,
} from "lucide-react";
import Holo3DVisualizer from "@/components/Holo3DVisualizer";
import Galaxy3DVisualizer from "@/components/Galaxy3DVisualizer";
import SceneCoreVisual from "./SceneCoreVisual";
import LyricPosterModal from "./LyricPosterModal";
import { LyricLine, LyricLoadState, MusicInfo, RawPlatformTrack } from "@/types/music";
import type { PlayMode } from "@/lib/platforms";
import { QUALITY_OPTIONS } from "@/lib/platforms";
import { formatTime } from "@/lib/lrcParser";
import type { HoloThemeId } from "@/lib/settings";
import { saveSettings, useSettings } from "@/lib/settings";
import { LyricFlowText } from "./LyricFlow";
import { useLyricWaveVars } from "@/hooks/useLyricEnergy";
import { useDragSeek } from "@/hooks/useDragSeek";
import { isAppRuntime, setNativeSpectrumEnabled } from "@/lib/appRuntime";
import { useStageParallax } from "@/hooks/useStageParallax";
import { nextStageLevel, previousStageLevel, shouldMount3D, isLeftColumnVisible, type StageLevel } from "@/lib/stageLayers";
import { useTapLayer } from "@/hooks/useTapLayer";
import { cx } from "@/components/ui";
import { LyricSceneLayer } from "./LyricScene";
import { LYRIC_SCENE_LIST, resolveScene, sceneForm, sceneStyleVars, stageTotalOf, type LyricSceneId } from "@/lib/lyricScene";
import { FLOATING_COLOR_STYLES, FLOATING_FONT_OPTIONS } from "@/lib/floatingLyric";
import { extractDominantColor, type DominantColor } from "@/lib/dominantColor";

const LYRIC_PX = [15, 18, 22, 26] as const;

/**
 * 近景光点：视差最前层。depth 越大离镜头越近、跟随指针移动得越远。
 * 位置刻意避开正中央（不挡歌词），分布在四周，形成"镜头在空间里移动"的错觉。
 */
const NEAR_DOTS = [
  { x: 6, y: 16, d: 1.9, s: 3 },
  { x: 14, y: 62, d: 1.4, s: 2 },
  { x: 22, y: 84, d: 2.2, s: 3 },
  { x: 34, y: 10, d: 1.2, s: 2 },
  { x: 47, y: 90, d: 1.7, s: 2 },
  { x: 58, y: 6, d: 2.0, s: 3 },
  { x: 66, y: 38, d: 1.3, s: 2 },
  { x: 74, y: 74, d: 1.8, s: 3 },
  { x: 84, y: 14, d: 1.5, s: 2 },
  { x: 92, y: 52, d: 2.1, s: 3 },
  { x: 88, y: 88, d: 1.2, s: 2 },
  { x: 41, y: 30, d: 1.6, s: 2 },
] as const;

/** 舞台歌词色板顺序（设置面板展示用；"scene" 哨兵单独渲染为「跟随场景」） */
const STAGE_COLOR_ORDER = ["cyan", "crimson", "gold", "aurora", "white", "violet", "emerald", "sunset"] as const;

interface LyricStageProps {
  isOpen: boolean;
  onClose: () => void;
  track: MusicInfo | null;
  lyrics: LyricLine[];
  lyricLoadState: LyricLoadState;
  onRetryLyrics: () => void;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isResolving: boolean;
  sourceName: string;
  /** 实际播放音质（可能与请求音质不同） */
  actualQuality?: string | null;
  /** 解析引擎 */
  engine?: string | null;
  /**
   * 歌词来源。跨平台回退时可能是 "qq" / "kugou" / "netease-lookup"，
   * 需要在 UI 上标注 —— 否则用户会疑惑「网易云的歌怎么是酷狗的歌词」。
   */
  lyricSource?: "own" | "qq" | "kugou" | "netease-lookup" | null;
  isFav: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (t: number) => void;
  onToggleFav: () => void;
  /** 当前播放模式与循环切换（歌词页内直接切换，不必回播放条） */
  playMode: PlayMode;
  onCycleMode: () => void;
  /** 打开设置中心「播放与歌词」：舞台场景 / 字号 / 译文等全部集中在那里。
    *  歌词页只保留这一个设置入口（顶栏右上角），避免同一功能两处重复。 */
  onOpenSettings?: () => void;
  /** 播放列表（与全局播放条共用同一份队列数据） */
  queue: RawPlatformTrack[];
  /** 当前播放曲目的唯一键（用于在队列里高亮定位） */
  currentKey?: string;
  onPlayQueueIndex: (index: number) => void;
  onRemoveQueueIndex: (index: number) => void;
  onClearQueue: () => void;
  /** 播放列表拖拽排序（与全局播放列表同一套语义） */
  onReorderQueue: (from: number, to: number) => void;
  /** 切换音质档位（歌词页内直接切，不必回播放条；不传则音质区只读展示） */
  onChangeQuality?: (q: import("@/lib/platforms").QualityKey) => void;
  /** 用指定平台候选曲目换源播放（聚合器独有的跨平台换源） */
  onPlayTrack?: (t: RawPlatformTrack) => void;
  /** 获取当前播放的音频元素（3D 声场读取真实频谱能量） */
  getAudio?: () => HTMLAudioElement | null;
  /** 声场主色（跟随主题） */
  primaryColor?: string;
}

const MODE_LABEL: Record<PlayMode, string> = {
  order: "顺序播放",
  single: "单曲循环",
  shuffle: "随机播放",
  heartbeat: "心动模式（智能偏好漫游）",
};

/** 网易云风格唱针：播放时搭在唱片上，暂停时抬起 */
function Needle({ playing }: { playing: boolean }) {
  return (
    <svg
      width="92"
      height="142"
      viewBox="0 0 110 170"
      className="pointer-events-none absolute -right-6 -top-5 z-20 transition-transform duration-700 ease-out"
      /* 旋转支点用百分比：尺寸随唱片一起缩放时，唱针不会被甩出去 */
      style={{ transformOrigin: "71% 9%", transform: playing ? "rotate(12deg)" : "rotate(-20deg)" }}
    >
      <circle cx="78" cy="16" r="14" fill="#7d838d" stroke="#d6dae0" strokeWidth="2" />
      <circle cx="78" cy="16" r="5" fill="#2b2b2b" />
      <path d="M78 16 L40 118" stroke="#cfd4db" strokeWidth="7" strokeLinecap="round" />
      <rect x="22" y="112" width="26" height="38" rx="5" fill="#9aa1ab" transform="rotate(18 35 131)" />
    </svg>
  );
}

export default function LyricStage(props: LyricStageProps) {
  const {
    isOpen,
    onClose,
    track,
    lyrics,
    lyricLoadState,
    onRetryLyrics,
    currentTime,
    duration,
    isPlaying,
    isResolving,
    sourceName,
    lyricSource,
    isFav,    onTogglePlay,
    onPrev,
    onNext,
    onSeek,
    onToggleFav,
    playMode,
    onCycleMode,
    onOpenSettings,
    queue,
    currentKey,
    onPlayQueueIndex,
    onRemoveQueueIndex,
    onClearQueue,
    onReorderQueue,
    getAudio,
    primaryColor,
  } = props;

  // 歌词页配置（舞台场景 / 字号 / 译文 / 动效档）统一持久化在设置中心
  const [appSettings, patchAppSettings] = useSettings();
  const lyricSize = appSettings.stageLyricSize;
  const showTranslation = appSettings.stageShowTranslation;
  // 场景 = 总纲：一名多用（背景层 + 左视觉 + 动效预算 + 歌词配色/形态）
  // 开发校验：?stage=1&scene=<id> 可强制指定场景（仅 dev 直通生效，覆盖本机已保存设置），
  // 便于无头浏览器核对每个场景的左视觉 prop 分支
  const devSceneId: LyricSceneId | null = (() => {
    if (typeof window === "undefined") return null;
    const q = new URLSearchParams(window.location.search);
    if (q.get("stage") !== "1") return null;
    const s = q.get("scene");
    return s && LYRIC_SCENE_LIST.some((x) => x.id === s) ? (s as LyricSceneId) : null;
  })();
  const activeScene = resolveScene(devSceneId ?? appSettings.stageScene, track);
  const stageTotal = stageTotalOf(activeScene);
  const prop = stageTotal.prop;
  // 动效档位：全局硬开关 × 场景预算；静档 / reduced-motion 下装饰动画全部停映
  const motionTier = appSettings.motionTier;
  const motionOn = motionTier === "on" && stageTotal.motion > 0;
  const motionLite = motionTier === "lite" && stageTotal.motion > 0;
  /*
   * 3D 左视觉的挂载条件必须跟随 effectiveProp，不能用原始 prop。
   *
   * 踩过的坑：用户在 holo/galaxy 场景下手动切到「黑胶」或「封面」视图时，
   * effectiveProp 变成 vinyl/cover，但 holoOn 仍按 prop 判定为真 ——
   * 于是 3D 可视化以 absolute inset-0 盖在黑胶唱片上，两者重叠互相遮挡。
   * 这几个左视觉形态本就是互斥的，这里统一按最终生效的形态判断。
   *
   * 注意 effectiveProp 在下方才声明，所以这两个常量移到它之后计算。
   */
  // 歌词配色（三层回退）：① 用户在舞台配置里选了具体色（stageLyricColorKey ≠ scene）
  // → 强制自选色板；② 场景配色开关开 → 场景双色/高光；③ 关 → 全局主题色。
  // 注意：自选色板与浮窗歌词共用一套（FLOATING_COLOR_STYLES），两处体验一致。
  const stageColorKey = appSettings.stageLyricColorKey ?? "scene";
  const pickedColor =
    stageColorKey && stageColorKey !== "scene"
      ? (FLOATING_COLOR_STYLES[stageColorKey as Exclude<typeof stageColorKey, "scene">] ?? null)
      : null;
  const lyricFrom = pickedColor
    ? pickedColor.solid
    : appSettings.lyricSceneColor
      ? activeScene.flow.from
      : (primaryColor ?? "#c20c0c");
  const lyricTo = pickedColor
    ? "#ffffff"
    : appSettings.lyricSceneColor
      ? activeScene.flow.to
      : "#ffffff";
  const lyricGlow = pickedColor
    ? pickedColor.preview
    : appSettings.lyricSceneColor
      ? activeScene.accent
      : (primaryColor ?? "#c20c0c");
  // 歌词字体（两层回退）：用户自选字体（全场景统一）→ 场景形态字体（kai/vast/…）。
  // 字距/字重/光晕/入场动效仍由场景形态给出——只换字形不换性格，零网络字体。
  const stageFontKey = appSettings.stageLyricFont ?? "";
  const pickedFamily = stageFontKey ? FLOATING_FONT_OPTIONS[stageFontKey].family : null;
  const activeForm = appSettings.lyricSceneForm ? sceneForm(activeScene) : null;
  const lyricFamily = pickedFamily ?? activeForm?.family;
  // 随歌曲波动：真实频谱能量 → CSS 变量（接线在 scrollRef 声明之后）
  const waveOn = appSettings.stageLyricWave && motionTier !== "off";
  // 动效速度倍率（设置「动效速度」0.5~2）：WebGL pace 与 CSS playbackRate 共用
  const animSpeed = appSettings.stageAnimSpeed;
  // 自定义歌词背景图（用户上传）：有图 → 场景背景让位，图上叠加压暗 veil 保可读
  const bgImage = appSettings.stageBgDataUrl;
  const bgMotionOn = appSettings.stageBgMotion && motionTier !== "off";
  // 动态背景模型（22 号稿）：模式 / 运动方式 / 强度 / 独立速度 / 效果 / 焦点 / 暂停仍运动
  const bgMode = appSettings.stageBgMode;
  const bgPreset = appSettings.stageBgPreset;
  const bgIntensity = appSettings.stageBgIntensity;
  const bgSpeed = appSettings.stageBgSpeed;
  const bgLight = appSettings.stageBgLight;
  const bgParticles = appSettings.stageBgParticles;
  const bgFocusX = appSettings.stageBgFocusX;
  const bgFocusY = appSettings.stageBgFocusY;
  const bgContinue = appSettings.stageBgContinueWhenPaused;
  // 页面可见性：后台时不继续跑背景动画（系统冻结页面时定时器本就不触发，这里只是显式口径）
  const pageVisible = typeof document === "undefined" ? true : !document.hidden;
  // 背景运动活性：暂停歌曲默认不冻结（用户关闭「暂停仍运动」或全局静档才冻结）
  const bgMotionActive =
    bgMotionOn && (isPlaying || bgContinue) && pageVisible;
  // 时光机：按播放进度在场景库中循环切换背景；动态照片/静态封面沿用当前场景背景
  const bgSceneId: LyricSceneId = (() => {
    if (bgMode !== "timemachine" || devSceneId || !duration || duration <= 0) {
      return devSceneId ?? appSettings.stageScene;
    }
    const pool = LYRIC_SCENE_LIST.map((x) => x.id);
    if (pool.length === 0) return appSettings.stageScene;
    const ratio = Math.min(1, Math.max(0, currentTime / duration));
    const idx = Math.min(pool.length - 1, Math.floor(ratio * pool.length));
    return pool[idx];
  })();

  const [panel, setPanel] = useState<"lyric" | "comments">("lyric");
  /** 沉浸页内的播放列表浮窗（不再借用播放条旁的全局浮窗） */
  const [queueOpen, setQueueOpen] = useState(false);
  /** 歌词海报弹层（当前句 + 场景配色 → 1080×1440 分享图） */
  const [posterOpen, setPosterOpen] = useState(false);
  /**
   * 播放页三视图（对标网易云播放页实测：黑胶 / 封面 / 歌词三容器共存切换）
   * - vinyl: 默认视图 = 黑胶唱片 + 唱针（产品定调：播放器样式与舞台场景是
   *   两个维度——播放器样式归这里，舞台场景只做歌词信息下方的背景层）
   * - scene: 跟随场景总纲（点击当前黑胶 pill 可切回，由场景自带左视觉）
   * - cover: 强制巨幅封面（QQ 播放页的封面占比范式）
   * - lyric: 隐藏左视觉单栏读词（App 端由层级导航承担，Web 端由该 pill 切换）
   */
  const [viewMode, setViewMode] = useState<"scene" | "vinyl" | "cover" | "lyric">("vinyl");
  /** 三层交互中的舞台内层级：首页播放条由父级负责，这里从沉浸播放器开始。 */
  const [stageLevel, setStageLevel] = useState<StageLevel>("player");
  /**
   * 层次递进导航仅 App 端（手机窄屏，一屏装不下播放器 + 完整歌词）：
   *   App：播放器层 → 点「正在播放」→ 歌词详情层（递进展示详细歌词信息）
   *   Web：不做层级——左置播放器样式 + 右侧歌词信息同屏平铺，
   *        舞台场景置底于歌词信息下方当背景（用户明确的产品差异）
   */
  const layeredNav = isAppRuntime;
  /** 歌曲操作面板（对标网易云「更多菜单」/ QQ 歌曲面板） */
  const [trackMenuOpen, setTrackMenuOpen] = useState(false);
  /** 音质与音源切换面板（QQ 音质阶梯 + 聚合器跨平台换源） */
  const [qualitySheetOpen, setQualitySheetOpen] = useState(false);
  /** 评论总数（评论区打开后回传，用于页签徽标与歌曲面板） */
  const [commentCount, setCommentCount] = useState<number | null>(null);
  /** 当前曲目封面主色（用于整页氛围染色；取色失败保持 null 回退默认） */
  const [stageColor, setStageColor] = useState<DominantColor | null>(null);

  /** 当前生效的左视觉实体：显式视图优先于场景声明 */
  const effectiveProp = viewMode === "vinyl" ? "vinyl" : viewMode === "cover" ? "cover" : prop;
  /**
   * WebGL 形态的挂载判断统一走 stageLayers 的 shouldMount3D。
   *
   * 这里原本是三行手写的 `effectiveProp === x && ... && !!getAudio`，
   * 与 stageLayers.ts 里那份被穷举测试覆盖的规则各写一套 —— 而
   * 「3D 盖在黑胶上」这个缺陷当初就是两套条件不一致造成的。
   * 改为复用同一个函数后，互斥规则只有一个真源。
   */
  const motionActive = motionOn || motionLite;
  const holoOn = shouldMount3D("holo", effectiveProp, motionActive, !!getAudio);
  const galaxyOn = shouldMount3D("galaxy", effectiveProp, motionActive, !!getAudio);
  /**
   * 歌词详情（歌词/评论面板）何时在场：
   *   App：播放器层 → 点击后进入歌词详情层（层次递进）
   *   Web：始终在场（与左置播放器同屏平铺，不做层级）
   */
  const lyricDetailOpen = !layeredNav || stageLevel === "lyrics";
  /** 左视觉的展示阶段：Web 恒在场；App 仅播放器层展示（歌词详情层让位给歌词） */
  const leftPhase = layeredNav ? !lyricDetailOpen : true;
  const leftColumnVisible = leftPhase && isLeftColumnVisible(viewMode, effectiveProp);
  /** 播放器层保留视觉主体；歌词详情层只展示歌词内容。 */
  const leftColumnForced = leftPhase && (viewMode === "vinyl" || viewMode === "cover" || viewMode === "scene");
  /** 舞台点击语义：App 单击进入歌词详情（Web 歌词同屏常显，单击不导航），双击播放/暂停 */
  const stageHint = layeredNav ? "单击查看歌词，双击播放或暂停" : "双击播放或暂停";

  /**
   * 舞台点击语义：播放器层单击进入歌词详情，双击播放/暂停。
   * 歌词详情层不再继续导航，避免用户点击歌词时被送入未知状态。
   * Web 端没有层级（歌词同屏），单击保持空闲，只留双击播放/暂停。
   */
  const stageTap = useTapLayer(
    () => {
      if (layeredNav && stageLevel === "player") setStageLevel(nextStageLevel(stageLevel));
    },
    onTogglePlay
  );

  /** 播放模式图标 + 文案：与播放条保持同一套语义 */
  const MODE_LABEL: Record<PlayMode, string> = {
    order: "顺序播放",
    single: "单曲循环",
    shuffle: "随机播放",
    heartbeat: "心动模式",
  };
  const ModeIcon =
    playMode === "single"
      ? Repeat1
      : playMode === "shuffle"
        ? Shuffle
        : playMode === "heartbeat"
          ? HeartPulse
          : Repeat;

  const scrollRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);

  // 随歌曲波动：把频谱能量写到歌词滚动容器的 CSS 变量上（低频缩放/中频光晕/高频字距）
  useLyricWaveVars(scrollRef, getAudio, isPlaying, waveOn && isOpen);

  /**
   * 原生频谱订阅：沉浸式舞台打开时让 Media3 开始推送 FFT 频带，
   * 关闭时退订。App 内 WebView 没有 <audio>，这是 3D 可视化唯一的数据源；
   * 不在舞台上时退订，避免白跑一条 25fps 的事件通道。
   */
  useEffect(() => {
    if (!isAppRuntime) return;
    const wanted = isOpen && motionTier !== "off";
    void setNativeSpectrumEnabled(wanted);
    return () => {
      if (wanted) void setNativeSpectrumEnabled(false);
    };
  }, [isOpen, motionTier]);

  // 动效速度：把速度倍率应用到舞台容器内全部 Web Animations（CSS 循环动画统一变速）。
  // document.getAnimations() 覆盖声明式 CSS 动画；挂载/场景切换后重扫一次即可，
  // 动画周期本身不变（回退只需移除 playbackRate 覆盖），实现零重建、即改即生效。
  const rootRef = useRef<HTMLDivElement>(null);
  /** 视差：把归一化指针位写进 --px/--py，供场景/唱片/歌词/近景光点分层消费 */
  const parallaxRef = useStageParallax(isOpen && motionTier !== "off");
  /** 同一个 DOM 既要给动画变速用，也要给视差写变量，用回调 ref 合并 */
  const setStageRoot = useCallback(
    (node: HTMLDivElement | null) => {
      rootRef.current = node;
      parallaxRef.current = node;
    },
    [parallaxRef]
  );
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (motionTier === "off") return;
    const rate = motionLite ? animSpeed * 0.5 : animSpeed;
    const apply = () => {
      for (const a of root.getAnimations({ subtree: true })) {
        if (a instanceof CSSAnimation) a.playbackRate = Math.max(0.1, rate);
      }
    };
    apply();
    // 场景/歌词内容切换会产生新动画；轻量重扫两轮兜底
    const t1 = globalThis.setTimeout(apply, 60);
    const t2 = globalThis.setTimeout(apply, 900);
    return () => {
      globalThis.clearTimeout(t1);
      globalThis.clearTimeout(t2);
    };
  }, [animSpeed, motionTier, motionLite, isOpen, activeScene.id, prop]);

  /** 每次打开舞台都回到默认视图：黑胶唱片播放器样式（产品定调的出厂形态）。 */
  useEffect(() => {
    if (!isOpen) return;
    // 延迟一轮重置，避免 effect 内同步 setState 触发级联渲染。
    const t = globalThis.setTimeout(() => {
      setStageLevel("player");
      setViewMode("vinyl");
    }, 0);
    return () => globalThis.clearTimeout(t);
  }, [isOpen]);

  /**
   * 向 PWA 安装提示广播舞台开合状态。
   *
   * 沉浸舞台是 z-[60] 的全屏层，安装浮条（z-[76]）会压在它上面挡住歌词与控制区。
   * 这里不 import PwaPrompts（避免组件互相耦合），只派一个自定义事件；
   * PwaPrompts 订阅后自行决定「舞台开着就不提示」。关闭时不补弹——
   * 安装引导本就是低优先级营销位，错过这一次比打断沉浸体验好。
   */
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.dispatchEvent(new CustomEvent("holo-stage-open", { detail: { open: isOpen } }));
    } catch {
      /* 老浏览器无 CustomEvent 构造：忽略，安装提示仍按旧行为 */
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // 阻止外层 page.tsx 监听器同时执行（外层会无条件直接退出歌词页）
        e.stopImmediatePropagation();
        // 层层递进退出（App）：海报 → 面板 → 歌词详情 → 沉浸播放器 → 关闭舞台
        // Web 无歌词详情层级，海报/面板收起后直接关闭舞台
        if (posterOpen) setPosterOpen(false);
        else if (queueOpen) setQueueOpen(false);
        else if (layeredNav && stageLevel === "lyrics") setStageLevel(previousStageLevel(stageLevel));
        else onClose();
        return;
      }
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      // 与 page.tsx 同一规则：焦点在控件上时，Space 是「激活按钮」，
      // 舞台的「空格 = 播放/暂停」不能把它吞掉（否则舞台里的收藏、关闭等按钮键盘按不动）。
      const inControl = !!el?.closest('button, a[href], [role="button"], [contenteditable="true"]');
      if (e.code === "Space" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT" && !inControl) {
        e.preventDefault();
        // 阻止外层全局快捷键同时触发导致两次 toggle（播放变暂停又瞬间恢复播放）
        e.stopImmediatePropagation();
        onTogglePlay();
      }
    };
    // 捕获阶段拦截：page.tsx 的全局快捷键也监听 window keydown（且注册更早），
    // 不抢占的话按一次 Esc 会直接跳出歌词页，来不及先收海报 / 播放列表。
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, onClose, onTogglePlay, queueOpen, posterOpen, stageLevel, layeredNav]);

  // 退出沉浸页时收起面板，避免下次打开残留上一次的开合状态。
  // 收合动作放到下一轮微/宏任务里落地，避免在 effect 体内同步 setState（会触发级联渲染告警）。
  useEffect(() => {
    if (isOpen) return;
    const t = globalThis.setTimeout(() => setQueueOpen(false), 0);
    return () => globalThis.clearTimeout(t);
  }, [isOpen]);

  let activeIndex = -1;
  for (let i = 0; i < lyrics.length; i++) {
    if (currentTime >= lyrics[i].time) activeIndex = i;
    else break;
  }

  /** 把当前句滚到容器垂直中央 */
  const centerActiveLine = useCallback((behavior: ScrollBehavior) => {
    const container = scrollRef.current;
    const el = activeRef.current;
    if (!container || !el) return;
    container.scrollTo({
      top: Math.max(0, el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2),
      behavior,
    });
  }, []);

  // 换句 / 歌词刚到达时跟随（平滑）
  useEffect(() => {
    centerActiveLine("smooth");
    // lyrics 入依赖：暂停时打开（当前句不变）也要在歌词到达后定位一次，
    // 否则会停在列表顶部的版权信息处，当前句在几屏之外。
  }, [activeIndex, lyrics, centerActiveLine]);

  // 舞台打开后的补定位：View Transition 播放期间浏览器会合并掉平滑滚动，
  // 打开瞬间的定位经常被吞掉，快照结束后（≈320ms）再瞬时落位一次兜底。
  useEffect(() => {
    if (!isOpen) return;
    const t1 = globalThis.setTimeout(() => centerActiveLine("auto"), 80);
    const t2 = globalThis.setTimeout(() => centerActiveLine("auto"), 400);
    return () => {
      globalThis.clearTimeout(t1);
      globalThis.clearTimeout(t2);
    };
  }, [isOpen, centerActiveLine]);

  // 移动端手势滑动切歌：左滑下一首，右滑上一首
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  /** 触摸起点是否落在歌词区：只有歌词区才响应切歌手势，控制区上滑不能误切 */
  const touchOnLyrics = useRef(false);
  /** 本次触摸是否已经触发过动作：一次手势只切一首，避免滑动抖动连切 */
  const touchFired = useRef(false);
  /** 触摸起点时间戳：用于双击（轻点）判定 */
  const touchStartT = useRef(0);
  /** 上一次轻点时间戳：与本次间隔 <320ms 判定为双击 */
  const lastTapAt = useRef(0);
  const [swipeHint, setSwipeHint] = useState<string | null>(null);
  const hintTimer = useRef<number | null>(null);

  /** 幂等的瞬态提示：连续滑动时重置而非叠加多个定时器互相打断 */
  const flashHint = (text: string) => {
    setSwipeHint(text);
    if (hintTimer.current) window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setSwipeHint(null), 1000);
  };

  useEffect(
    () => () => {
      if (hintTimer.current) window.clearTimeout(hintTimer.current);
    },
    []
  );

  const handleTouchStart = (e: React.TouchEvent) => {
    // 控制区 / 面板区不参与切歌手势（否则点收藏、拖进度条的自然抖动会切歌）
    const target = e.target as HTMLElement | null;
    const interactive = target?.closest("button,input,a,[role='slider'],[role='dialog'],[data-no-swipe]");
    touchOnLyrics.current = !interactive;
    touchFired.current = false;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    touchStartT.current = Date.now();
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const deltaX = e.changedTouches[0].clientX - touchStartX.current;
    const deltaY = e.changedTouches[0].clientY - touchStartY.current;
    const duration = Date.now() - touchStartT.current;
    touchStartX.current = null;
    touchStartY.current = null;

    if (!touchOnLyrics.current || touchFired.current) return;

    // 双击收藏（对标网易云）：轻点（位移 <12px、时长 <250ms）且与上一次轻点间隔 <320ms。
    // 网易云语义：双击只加收藏，已收藏时不取消（取消走红心按钮），避免误触丢收藏。
    const isTap = Math.abs(deltaX) < 12 && Math.abs(deltaY) < 12 && duration < 250;
    if (isTap) {
      const now = Date.now();
      if (now - lastTapAt.current < 320) {
        lastTapAt.current = 0;
        touchFired.current = true;
        if (!isFav) {
          onToggleFav();
          flashHint("已添加到我的收藏 ♥");
        } else {
          flashHint("已在我的收藏 ♥");
        }
        return;
      }
      lastTapAt.current = now;
    }

    // 水平位移需大于 60px 且明显大于垂直位移，防止干扰歌词垂直滚动
    if (Math.abs(deltaX) > 60 && Math.abs(deltaY) < 80 && Math.abs(deltaX) > Math.abs(deltaY)) {
      touchFired.current = true;
      if (deltaX < 0) {
        onNext();
        flashHint("切至下一首");
      } else {
        onPrev();
        flashHint("切至上一首");
      }
      return;
    }
    // 下滑收起舞台（对标网易云手势）：需明显向下、且不是水平切歌；
    // 只在歌词面板已滚到顶部时触发，避免和「往上翻历史歌词」打架
    const scroller = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(".holo-stage-lyric");
    const atTop = !scroller || scroller.scrollTop <= 2;
    if (deltaY > 110 && Math.abs(deltaY) > Math.abs(deltaX) * 1.5 && atTop) {
      touchFired.current = true;
      onClose();
      flashHint("收起歌词页");
    }
  };

  // 开发校验：?stage=1 无曲目时用演示曲目渲染（生产无曲目仍返回 null），
  // 便于无头浏览器核对场景总纲背景层 / 左视觉 prop 分支的 DOM 与截图
  const devFallback =
    !track && isOpen && devSceneId !== undefined && typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("stage") === "1"
      ? {
          id: "dev",
          platform: "netease" as const,
          name: "舞台场景演示",
          artist: "Dev",
          album: "Stage QA",
          duration: 240,
          picUrl: "",
          nativeParams: {},
        }
      : null;
  /** 封面色源：在提前 return 之前取，避免 hooks 顺序问题 */
  const colorSrc = (track ?? devFallback)?.picUrl ?? "";

  /** 封面主色：切歌时重新取色，失败/卸载则丢弃（不阻塞渲染） */
  useEffect(() => {
    if (!colorSrc) return;
    let cancelled = false;
    void extractDominantColor(colorSrc).then((c) => {
      if (!cancelled && c) setStageColor(c);
    });
    return () => {
      cancelled = true;
    };
  }, [colorSrc]);

  // 进度条拖拽：必须在下面的早期 return 之前调用，否则违反 Hook 规则
  const dragSeek = useDragSeek({ duration, onSeek });

  const stageTrack = track ?? devFallback;
  if (!isOpen || !stageTrack) return null;

  // 拖拽时进度与时间读数都跟手指走，松手才真正定位
  const displayTime = dragSeek.isSeeking && dragSeek.previewTime !== null ? dragSeek.previewTime : currentTime;
  const pct = duration > 0 ? Math.min(100, (displayTime / duration) * 100) : 0;

  return (
    <div
      ref={setStageRoot}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      /* 场景色板也注入根节点：近景光点等根级装饰要消费 --scene-accent */
      style={{
        ...sceneStyleVars(activeScene),
        ["--bg-preset" as string]: bgPreset,
        ["--bg-intensity" as string]: String(bgIntensity),
        ["--bg-speed" as string]: String(bgSpeed),
        ["--bg-focus-x" as string]: `${bgFocusX}%`,
        ["--bg-focus-y" as string]: `${bgFocusY}%`,
      } as React.CSSProperties}
      data-bg-mode={bgMode}
      data-bg-preset={bgPreset}
      data-bg-light={bgLight ? "on" : "off"}
      data-bg-particles={bgParticles ? "on" : "off"}
      className="holo-stage-root animate-fade-in fixed inset-0 z-[60] flex touch-manipulation flex-col overflow-hidden bg-[#0b0c16] text-white"
    >
      {/* 移动端手势切歌瞬态提示浮层 */}
      {swipeHint && (
        <div className="pointer-events-none absolute left-1/2 top-24 z-50 -translate-x-1/2 rounded-full border border-white/20 bg-black/65 px-4 py-1.5 text-xs font-semibold text-white shadow-xl backdrop-blur-md animate-fade-in">
          {swipeHint}
        </div>
      )}
      {/* 专辑主色氛围层：真实取色（非模糊图），对标 QQ 音乐/网易云的整页染色沉浸感 */}
      {stageColor && !bgImage && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-700"
          style={{
            background: `radial-gradient(120% 90% at 18% 8%, rgba(${stageColor.rgb}, 0.46) 0%, rgba(${stageColor.rgb}, 0.16) 38%, transparent 68%),
                         radial-gradient(110% 85% at 88% 96%, rgba(${stageColor.rgb}, 0.32) 0%, transparent 62%)`,
            opacity: isPlaying ? 1 : 0.72,
          }}
        />
      )}
      {/* 专辑色晕底图（自定义背景未设置时才显示，避免与用户图打架）+ 场景总纲背景层 */}
      {!bgImage && (
        <div
          className="absolute inset-0 scale-150 bg-cover bg-center opacity-25 blur-[80px]"
          style={{ backgroundImage: `url(${stageTrack.picUrl})` }}
        />
      )}
      {/* 舞台场景：整页置底（absolute inset-0，DOM 序在 header/main 之下），
          黑胶播放器与右侧歌词信息都压在它上方 —— 场景是全页背景层，
          播放器样式（黑胶/封面）是左栏实体，两轴分离、互不挤占。
          bare：只渲染场景元素（星轨/颗粒/星云/粒子），基调与压暗层透明，
          页面暗底与专辑色晕直接透上来，场景不盖不透明底色。 */}
      <LyricSceneLayer sceneId={bgSceneId} track={track ?? stageTrack} playing={bgMotionActive} getAudio={getAudio} bare />
      {/* 近景光点层：视差最前，指针移动时比场景跑得更快，制造镜头纵深 */}
      {motionTier !== "off" && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[1]">
          {NEAR_DOTS.map((d, i) => (
            <span
              key={i}
              className="holo-near-dot"
              style={{
                left: `${d.x}%`,
                top: `${d.y}%`,
                width: d.s,
                height: d.s,
                ["--depth" as string]: d.d,
              } as React.CSSProperties}
            />
          ))}
        </div>
      )}
      {/* 用户自定义歌词背景图：铺满舞台，Ken Burns 缓推（场景 3D 左视觉/粒子仍在图上） */}
      {bgImage && (
        <>
          <div
            className="holo-bg-photo"
            data-motion={bgMotionOn ? (bgMotionActive ? "on" : "paused") : "off"}
            data-preset={bgPreset}
            style={{
              backgroundImage: `url(${bgImage})`,
              backgroundPosition: `${bgFocusX}% ${bgFocusY}%`,
              ["--bg-pace" as string]: bgMotionOn ? 1 / bgSpeed : 1,
            }}
            aria-hidden="true"
          />
          <div className="holo-bg-veil" aria-hidden="true" />
        </>
      )}
      {/* 暗角梯度（保留歌词可读性 · 静态无动画） */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/60" />

      {/* 顶栏：图标化极简（舞台形态等配置已收进设置中心）；刘海屏/状态栏安全区留白 */}
      <header className="relative z-10 flex items-center justify-between gap-2 px-3 pb-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-6 sm:pt-4">
        <button
          onClick={() => {
            if (layeredNav && stageLevel === "lyrics") setStageLevel(previousStageLevel(stageLevel));
            else onClose();
          }}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/85 transition hover:bg-white/20"
          title={layeredNav && stageLevel === "lyrics" ? "返回播放器" : "收起歌词页"}
          aria-label={layeredNav && stageLevel === "lyrics" ? "返回播放器" : "收起歌词页"}
        >
          <ChevronDown className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          {/* 沉浸态：标题退成辅助信息（缩小 + 降透明度），视觉重心让给歌词与唱片 */}
          <div className="truncate text-[13px] font-semibold text-white/85 sm:text-sm">{stageTrack.name}</div>
          <div className="truncate text-[10px] text-white/45 sm:text-[11px] sm:text-white/60">
            {stageTrack.artist} · {stageTrack.album}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {/* 三视图切换（对标网易云播放页黑胶/封面/歌词三容器，QQ 歌词 pill 范式）：
              显式视图优先于场景；再点一次当前视图回到「跟随场景」 */}
          {/*
            视图切换 pill 仅在宽屏显示。
            393px 实测：顶栏曾塞进 7 个控件，这三个只有 28px、间隙 2px，
            既低于 44px 可点击基线，也把「看什么」和「做什么」混在同一行。
            窄屏改为点击舞台内容区循环切换（见下方 stage-prop-root 的 onClick），
            这是网易云的做法：顶栏只留返回与更多，视图切换交给内容区本身。
          */}
          <div
            className="hidden items-center gap-0.5 rounded-full bg-white/10 p-0.5 sm:flex"
            role="group"
            aria-label="播放页视图切换"
          >
            {(
              [
                { id: "vinyl", Icon: Disc3, label: "黑胶唱片" },
                { id: "cover", Icon: ImageIcon, label: "巨幅封面" },
                { id: "lyric", Icon: AlignLeft, label: "单栏歌词" },
              ] as const
            ).map((v) => {
              const on =
                v.id === "lyric"
                  ? layeredNav
                    ? lyricDetailOpen
                    : viewMode === "lyric"
                  : viewMode === v.id;
              return (
                <button
                  key={v.id}
                  onClick={() => {
                    if (v.id === "lyric") {
                      if (layeredNav) setStageLevel("lyrics");
                      // Web 无层级：单栏歌词 = 收起左视觉、歌词通栏（再次点击回到黑胶）
                      else setViewMode(viewMode === "lyric" ? "vinyl" : "lyric");
                    } else {
                      setStageLevel("player");
                      setViewMode(on ? "scene" : v.id);
                    }
                  }}
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                    on ? "bg-white/25 text-white" : "text-white/55 hover:bg-white/10 hover:text-white/85"
                  }`}
                  title={on ? `${v.label}（再次点击恢复跟随场景）` : `${v.label}视图`}
                  aria-label={v.label}
                  aria-pressed={on}
                >
                  <v.Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>
          {/* 歌词 / 评论切换：对标网易云——内容切换收在右上角胶囊里，
              不再浮在歌词列顶部占一行视觉重量 */}
          {lyricDetailOpen && (
            <div className="flex items-center gap-0.5 rounded-full bg-white/10 p-0.5" role="group" aria-label="歌词与评论切换">
              {(
                [
                  { id: "lyric", label: "歌词", Icon: ScrollText },
                  { id: "comments", label: "评论", Icon: MessageSquare },
                ] as const
              ).map((p) => {
                const on = panel === p.id;
                const badge = p.id === "comments" && commentCount !== null && commentCount > 0;
                return (
                  <button
                    key={p.id}
                    onClick={() => setPanel(p.id)}
                    className={`relative flex h-7 w-7 items-center justify-center rounded-full transition ${
                      on ? "bg-white/25 text-white" : "text-white/55 hover:bg-white/10 hover:text-white/85"
                    }`}
                    title={p.label}
                    aria-label={p.label}
                    aria-pressed={on}
                  >
                    <p.Icon className="h-3.5 w-3.5" />
                    {badge && (
                      <span className="absolute -right-1 -top-1 min-w-[15px] rounded-full bg-[var(--holo-fill)] px-1 text-center text-[8px] font-bold leading-[14px] text-white shadow ring-1 ring-black/25">
                        {commentCount > 9999 ? `${Math.floor(commentCount / 10000)}w+` : commentCount > 999 ? "999+" : commentCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {/* 歌曲操作面板（对标网易云「更多菜单」/ QQ 歌曲面板：快捷图标 + 列表行） */}
          <button
            onClick={() => setTrackMenuOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/85 transition hover:bg-white/20"
            title="歌曲操作（收藏 / 分享 / 音质与音源）"
            aria-label="歌曲操作面板"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
          {/* 顶栏右侧不再放音质徽标：窄屏下它与「更多」并排会把顶栏撑出视口右缘。
              音质改到进度条下方居中（对标网易云播放页「极高音质」的数据位）。 */}
          {/* 海报与设置在窄屏收进「歌曲操作面板」，顶栏只保留返回与更多 */}
          <button
            onClick={() => setPosterOpen(true)}
            className="hidden h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/85 transition hover:bg-white/20 sm:flex"
            title="歌词海报（当前句 · 场景配色 · 导出 PNG）"
            aria-label="生成歌词海报"
          >
            <ImageDown className="h-4 w-4" />
          </button>
          <button
            onClick={() => onOpenSettings?.()}
            className="hidden h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/85 transition hover:bg-white/20 sm:flex"
            title="歌词页设置（舞台场景 · 动效档 · 字号 · 译文）"
            aria-label="歌词页设置"
          >
            <Settings2 className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main
        className={`relative z-10 flex-1 overflow-hidden px-4 pb-2 transition-all duration-500 sm:px-10 sm:pb-4 ${
          leftColumnForced && leftColumnVisible
            ? // 窄屏竖版专属：relative 舞台容器内「唱片居中偏上 + 歌词卡片限高叠其下」，
              // 平板/桌面（lg+）才回到左右双栏 —— 窄屏不再是把桌面双栏等比缩小。
              "flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-10"
            : effectiveProp === "none" || lyricDetailOpen
              ? "grid grid-cols-1 gap-6 max-w-4xl mx-auto w-full"
              : "grid grid-cols-1 gap-6 sm:gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"
        }`}
      >
        {/* 左：场景总纲声明的左视觉实体（prop）；pure 等单栏场景不渲染。
            显式三视图（黑胶/封面）优先于场景声明，且移动端也展示（紧凑置顶） */}
        {/*
          左视觉舞台的层叠分工（四层，z 轴自下而上）
          ------------------------------------------------------------------
          z-0  氛围层：光束、地台光晕等纯装饰，永远在最底，不接收指针事件
          z-10 实体层：黑胶 / 封面 / 3D 可视化。这三者互斥，同时只有一个在场
          z-20 信息层：叠在实体上的角标与状态（如暂停遮罩）
          z-30 交互层：需要点击的控件

          之前没有这套分工，所有元素都是裸的 absolute inset-0，
          谁后渲染谁在上，纯靠 DOM 顺序 —— 这正是唱片与 3D 互相遮挡的原因。
        */}
        {leftColumnVisible && (
          <div
            className={cx(
              "stage-prop-root relative items-center justify-center",
              // 窄屏 38vh 与歌词面板的 top-[38vh] 对齐：唱片在上、歌词卡片接其下，互不盖死
              leftColumnForced ? "flex h-[38vh] shrink-0 lg:h-auto" : "hidden lg:flex"
            )}
            data-prop={effectiveProp}
            data-anim={motionOn ? "full" : motionLite ? "lite" : "off"}
            style={sceneStyleVars(activeScene)}
            role="button"
            tabIndex={0}
            aria-label={stageHint}
            onKeyDown={(e) => {
              // 键盘用户：Enter 看词（仅 App 层级导航），空格交给全局快捷键处理播放/暂停
              if (e.key === "Enter") {
                e.preventDefault();
                if (layeredNav && stageLevel === "player") setStageLevel(nextStageLevel(stageLevel));
              }
            }}
            {...stageTap}
          >
          {holoOn && (
            <div className="pointer-events-none absolute inset-0 z-10 m-auto h-[460px] w-[460px] opacity-85">
              {/* 装饰性 3D：崩了静默消失（下方纯 CSS SceneCoreVisual 已是同形态兜底），不连坐整页 */}
              <HoloErrorBoundary label="全息可视化" decorative>
                <Holo3DVisualizer isPlaying={isPlaying} intensity={1.15} getAudio={getAudio} pace={motionLite ? 0.6 * animSpeed : animSpeed} />
              </HoloErrorBoundary>
            </div>
          )}
          {galaxyOn && (
            <div className="pointer-events-none absolute inset-0 z-10 m-auto h-[480px] w-[560px] opacity-90">
              <HoloErrorBoundary label="星系可视化" decorative>
                <Galaxy3DVisualizer isPlaying={isPlaying} intensity={1.2} getAudio={getAudio} pace={motionLite ? 0.6 * animSpeed : animSpeed} />
              </HoloErrorBoundary>
            </div>
          )}
          {/* 3D 场景在无音频实例 / WebGL 不可用时的兜底：场景核心（纯 CSS，形态仍由场景自带） */}
          {effectiveProp === "holo" && !holoOn && (
            <SceneCoreVisual scene={activeScene} isPlaying={isPlaying} getAudio={getAudio} live={motionOn || motionLite} speed={animSpeed} />
          )}
          {effectiveProp === "galaxy" && !galaxyOn && (
            <SceneCoreVisual scene={activeScene} isPlaying={isPlaying} getAudio={getAudio} live={motionOn || motionLite} speed={animSpeed} />
          )}
          {effectiveProp === "holo" && (
            <div className="pointer-events-none absolute inset-x-0 bottom-[6%] z-0 flex flex-col items-center">
              {/* 上升光束（从底座射向可视化核） */}
              <div
                className="mb-[-40px] h-[220px] w-[300px] opacity-70"
                style={{
                  background:
                    "conic-gradient(from 180deg at 50% 100%, transparent 36%, color-mix(in srgb, var(--scene-accent) 26%, transparent) 44%, color-mix(in srgb, var(--scene-secondary) 20%, transparent) 50%, color-mix(in srgb, var(--scene-accent) 26%, transparent) 56%, transparent 64%)",
                  maskImage: "linear-gradient(to top, black 5%, transparent 92%)",
                  WebkitMaskImage: "linear-gradient(to top, black 5%, transparent 92%)",
                  filter: "blur(14px)",
                  animation: motionOn && isPlaying ? "holo-cone-breathe 4.5s ease-in-out infinite" : undefined,
                }}
              />
              {/* 投影底座 */}
              <div
                className="relative h-4 w-[240px] rounded-[50%] border border-white/20"
                style={{
                  background:
                    "linear-gradient(180deg, color-mix(in srgb, var(--scene-accent) 22%, transparent), rgba(255,255,255,0.04))",
                  boxShadow: `0 0 40px color-mix(in srgb, var(--scene-accent) 35%, transparent), inset 0 1px 0 rgba(255,255,255,.35)`,
                }}
              >
                <span className="absolute inset-x-6 top-1/2 h-px -translate-y-1/2 bg-white/30" />
              </div>
              {/* 地面椭圆光斑 */}
              <div
                className="mt-1 h-10 w-[320px] rounded-[50%] blur-xl"
                style={{
                  background:
                    "radial-gradient(ellipse at center, color-mix(in srgb, var(--scene-accent) 30%, transparent), transparent 70%)",
                  animation: motionOn && isPlaying ? "holo-floor-breathe 4s ease-in-out infinite" : undefined,
                }}
              />
            </div>
          )}

          {/*
            唱片不再自带 onClick。点击语义统一由外层 stageTap 处理：
            单击看词、双击播放/暂停。若这里保留单击暂停，
            就会出现「点唱片是暂停、点旁边空白是看词」的分裂行为。
          */}
          {effectiveProp === "vinyl" && (
            <div
              className="group/disc holo-disc-tilt relative z-10 h-[260px] w-[260px] cursor-pointer max-lg:scale-[0.9]"
              title={stageHint}
            >
              <div
                className="vinyl-disc absolute inset-0 rounded-full shadow-[0_0_80px_rgba(0,0,0,0.75)] transition-transform duration-300 group-hover/disc:scale-[1.02]"
                style={{
                  animationPlayState: isPlaying && motionTier !== "off" ? "running" : "paused",
                  // 与播放条封面配对：缩略图「长成」这张唱片（View Transition 共享元素）
                  viewTransitionName: "holo-cover",
                }}
              >
                <div
                  className="absolute inset-0 rounded-full"
                  style={{
                    background:
                      "repeating-radial-gradient(circle at center, #151515 0px, #0a0a0a 2px, #1c1c1c 3px, #0a0a0a 4px)",
                  }}
                />
                <div className="absolute inset-[30%] overflow-hidden rounded-full ring-[8px] ring-[#0b0b0b]">
                  <HoloImage src={stageTrack.picUrl} alt={stageTrack.name} sizes="120px" priority />
                  {/* 悬浮微弱播放指示遮罩 */}
                  <div
                    className={`absolute inset-0 z-20 flex items-center justify-center bg-black/35 transition-opacity duration-200 ${
                      isPlaying ? "opacity-0 group-hover/disc:opacity-100" : "opacity-90"
                    }`}
                  >
                    {isPlaying ? (
                      <Pause className="h-6 w-6 text-white drop-shadow fill-current" />
                    ) : (
                      <Play className="h-6 w-6 translate-x-0.5 text-white drop-shadow fill-current" />
                    )}
                  </div>
                </div>
                <div className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#111] ring-2 ring-white/20" />
              </div>
              <Needle playing={isPlaying} />
            </div>
          )}

          {/* 巨幅封面视图（对标 QQ 播放页）。点击语义同样交给外层 stageTap */}
          {effectiveProp === "cover" && (
            <div
              className="group/cover relative z-10 flex h-full max-h-[52vh] w-full max-w-[420px] cursor-pointer items-center justify-center"
              title={stageHint}
            >
              {/* 封面同色晕（背景层已提供，这里补一重近身光） */}
              <div
                className="pointer-events-none absolute inset-[8%] rounded-full opacity-55 blur-[60px]"
                style={{ background: `url(${stageTrack.picUrl}) center/cover` }}
              />
              <div
                className="relative aspect-square h-full overflow-hidden rounded-[28px] shadow-[0_24px_80px_rgba(0,0,0,0.55)] ring-1 ring-white/10"
                style={{ viewTransitionName: "holo-cover" }}
              >
                <HoloImage
                  src={stageTrack.picUrl}
                  alt={stageTrack.name}
                  sizes="(max-width: 1024px) 60vw, 420px"
                  priority
                  className="h-full w-full"
                />
                {/* 播放态指示（播放中隐藏，hover/暂停显现） */}
                <div
                  className={`absolute inset-0 z-20 flex items-center justify-center bg-black/30 transition-opacity duration-200 ${
                    isPlaying ? "opacity-0 group-hover/cover:opacity-100" : "opacity-90"
                  }`}
                >
                  {isPlaying ? (
                    <Pause className="h-10 w-10 text-white drop-shadow fill-current" />
                  ) : (
                    <Play className="h-10 w-10 translate-x-0.5 text-white drop-shadow fill-current" />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
        )}

        {!lyricDetailOpen && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-6 lg:bottom-8">
            <button
              type="button"
              onClick={() => setStageLevel(nextStageLevel(stageLevel))}
              className="pointer-events-auto flex max-w-[min(92vw,520px)] items-center gap-3 rounded-full border border-white/15 bg-black/25 px-4 py-2.5 text-left shadow-xl backdrop-blur-md transition hover:bg-black/35"
              aria-label="打开歌词详情"
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="block truncate text-[11px] font-semibold text-white/90">正在播放</span>
                  {/* 跨平台歌词标注：本平台歌词不标注，避免噪音 */}
                  {lyricSource === "qq" || lyricSource === "kugou" || lyricSource === "netease-lookup" ? (
                    <span className="shrink-0 rounded-full border border-white/25 bg-white/10 px-1.5 py-[1px] text-[9px] font-medium text-white/80">
                      歌词来自 {lyricSource === "qq" ? "QQ音乐" : lyricSource === "kugou" ? "酷狗" : "网易云匹配"}
                    </span>
                  ) : null}
                </span>
                <span className="block truncate text-sm font-bold text-white">{activeIndex >= 0 ? lyrics[activeIndex]?.text : "等待歌词…"}</span>
              </span>
            </button>
          </div>
        )}

        {lyricDetailOpen && (
          /* 窄屏竖版：歌词面板限高叠在唱片下半（top 从唱片底部起算，绝不盖死唱片），
             桌面 lg+ 恢复流内右栏；App 层级导航仍走整块切换，这里只影响 Web。 */
          <div
            className="holo-lyric-depth absolute inset-x-3 top-[38vh] z-10 flex min-h-0 max-h-[calc(100%-38vh)] flex-col lg:relative lg:inset-auto lg:top-auto lg:z-10 lg:max-h-none"
            style={sceneStyleVars(activeScene)}
          >
            {panel === "comments" ? (
              <div className="relative z-10 min-h-0 flex-1">
                <HoloErrorBoundary label="评论区">
                  <CommentsPanel track={track} onTotalChange={setCommentCount} />
                </HoloErrorBoundary>
              </div>
            ) : (
              <>
                {/* 歌词详情层的来源标注：用户在详情层停留时间最长，
                    更需要知道词是不是来自别的平台 */}
                {lyricSource === "qq" || lyricSource === "kugou" || lyricSource === "netease-lookup" ? (
                  <div className="relative z-10 mb-1 flex justify-end px-1">
                    <span className="rounded-full border border-white/20 bg-black/25 px-2 py-0.5 text-[9px] font-medium text-white/75 backdrop-blur-sm">
                      歌词来自 {lyricSource === "qq" ? "QQ音乐" : lyricSource === "kugou" ? "酷狗" : "网易云匹配"}
                    </span>
                  </div>
                ) : null}
                <div
                ref={scrollRef}
                onClick={(e) => {
                  if (e.target === e.currentTarget) onTogglePlay();
                }}
                title="点击空白处可播放/暂停"
                  data-form={activeForm ? activeForm.id : "none"}
                  data-wave={waveOn ? "on" : "off"}
                  /* 歌词直接浮在场景里：不再用毛玻璃卡片，避免在歌词与舞台之间
                     隔出一层"模糊纸"。可读性交给文字自身的描边/光晕（见 .holo-stage-line），
                     场景的星轨/星云因此能连续穿过歌词区，保留 3D 纵深。
                     无障碍：歌词区是 region（读屏可进入），每行是 button（键盘可逐句定位）。 */
                  role="region"
                  aria-label={`歌词${track ? `：${track.name} - ${track.artist}` : ""}`}
                  className="holo-stage-lyric no-scrollbar relative z-10 mx-auto min-h-0 w-full max-w-[640px] flex-1 overflow-y-auto px-1 py-[22vh] sm:py-[34vh]"
                  style={{ maskImage: "linear-gradient(to bottom, transparent, black 12%, black 88%, transparent)" }}
              >
                {lyrics.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 pt-24 text-white/60" role="status" aria-live="polite">
                    {lyricLoadState === "loading" ? (
                      <>
                        <Loader2 className="h-8 w-8 animate-spin" />
                        <p className="text-sm">正在获取歌词…</p>
                      </>
                    ) : lyricLoadState === "error" ? (
                      <>
                        <Disc3 className="h-10 w-10 text-white/35" />
                        <p className="text-sm">歌词获取失败</p>
                        <p className="max-w-[260px] text-center text-[11px] leading-relaxed text-white/45">
                          歌曲仍可继续播放。请检查网络后重试。
                        </p>
                        <button
                          type="button"
                          onClick={onRetryLyrics}
                          className="min-h-11 rounded-full border border-white/20 bg-white/10 px-5 text-xs font-semibold text-white transition hover:bg-white/15"
                        >
                          重试获取歌词
                        </button>
                      </>
                    ) : lyricLoadState === "empty" ? (
                      <>
                        <Disc3 className="h-10 w-10 text-white/25" />
                        <p className="text-sm">暂时没有可用歌词</p>
                        <p className="max-w-[260px] text-center text-[11px] leading-relaxed text-white/40">
                          已尝试可用歌词来源；这不一定表示歌曲是纯音乐。
                        </p>
                      </>
                    ) : (
                      <p className="text-sm">歌词尚未就绪</p>
                    )}
                  </div>
                ) : (
                  lyrics.map((line, idx) => {
                    const active = idx === activeIndex;
                    const activeSize = Math.round(LYRIC_PX[lyricSize] * 0.88);
                    // 焦点与景深：当前句满不透明；邻句按与当前句的距离逐级降透明度
                    // （1 句内 0.42 / 2 句 0.3 / 3 句外 0.2），读词时视线自然被
                    // 当前句带走。不加任何左侧标记/色条——按产品要求保持纯净。
                    const dist = Math.abs(idx - activeIndex);
                    const idleOpacity = dist <= 1 ? 0.42 : dist === 2 ? 0.3 : 0.2;
                    return (
                      <div
                        key={`${line.time}-${idx}`}
                        ref={active ? activeRef : undefined}
                        onClick={() => onSeek(line.time)}
                        onKeyDown={(e) => {
                          // 键盘逐句定位：Enter / Space 与点击同义（seek 到该行时间）
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            onSeek(line.time);
                          }
                        }}
                        tabIndex={0}
                        role="button"
                        aria-current={active ? "true" : undefined}
                        aria-label={`${formatTime(line.time)} ${line.text}`}
                        className={`relative cursor-pointer rounded-lg px-4 py-3 text-center transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:px-4 ${
                          active ? "holo-lyric-active" : ""
                        }`}
                      >
                        {active ? (
                          <div
                            className={waveOn ? "holo-wave-line" : undefined}
                            style={waveOn ? ({ ["--wave-glow"]: `${lyricGlow}cc` } as React.CSSProperties) : undefined}
                          >
                            <LyricFlowText
                              chars={line.chars}
                              text={line.text}
                              currentTime={currentTime}
                              playing={isPlaying}
                              enabled={appSettings.stageWordFlow}
                              from={lyricFrom}
                              to={lyricTo}
                              idle="rgba(255,255,255,0.45)"
                              className="holo-stage-line leading-relaxed"
                              style={{
                                fontFamily: lyricFamily,
                                fontSize: `${Math.round(activeSize * (activeForm?.scale ?? 1))}px`,
                                fontWeight: activeForm?.weight ?? 700,
                                letterSpacing: activeForm?.tracking ?? "normal",
                                textShadow:
                                  activeForm?.glow === "strong"
                                    ? `0 0 10px ${lyricGlow}ee, 0 0 26px ${lyricGlow}66`
                                    : `0 0 14px ${lyricGlow}cc`,
                              }}
                            />
                          </div>
                        ) : (
                          <p
                            className="leading-relaxed transition-all duration-300"
                            style={{
                              fontFamily: lyricFamily,
                              fontSize: `${Math.max(12, Math.round((activeSize - 5) * (activeForm?.scale ?? 1)))}px`,
                              fontWeight: activeForm?.idleWeight ?? 400,
                              letterSpacing: activeForm?.idleTracking ?? "normal",
                              color: `rgba(255,255,255,${Math.min(idleOpacity, activeForm?.idleOpacity ?? 1)})`,
                            }}
                          >
                            {line.text}
                          </p>
                        )}
                        {showTranslation && line.translation && (
                          <p className={`mt-1 text-xs ${active ? "text-white/80" : "text-white/30"}`} style={{ color: active ? undefined : `rgba(255,255,255,${idleOpacity * 0.7})` }}>{line.translation}</p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
                </>
            )}
          </div>
        )}
      </main>

      {/* 底部控制区：只保留播放本质操作，全部图标化（倍速/字号/主题已进设置中心）。
          移动端体验：① 安全区内边距（iPhone 手势条不压按钮）；② 进度条触控区扩到 32px 高
          （视觉仍是细条）；③ 图标按钮 ≈40px 触控目标，播放键 56px——听歌操作永不误触。 */}
      <footer className="relative z-10 border-t border-white/10 bg-black/30 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:px-8">
        <div className="mx-auto flex max-w-[900px] items-center gap-3 sm:gap-4">
          <span className="w-10 shrink-0 text-right font-mono text-[11px] tabular-nums text-white/60 sm:w-11 sm:text-xs">
            {formatTime(currentTime)}
          </span>
          {/* 进度条加粗 + 拖拽时的时间气泡（对标网易云：拖到哪里，气泡就跟到哪里） */}
          <div
            {...dragSeek.handlers}
            className="group relative flex flex-1 cursor-pointer touch-none select-none items-center py-3"
            role="slider"
            aria-label="播放进度"
            aria-valuemin={0}
            aria-valuemax={Math.floor(duration)}
            aria-valuenow={Math.floor(displayTime)}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") onSeek(Math.min(duration, currentTime + 5));
              if (e.key === "ArrowLeft") onSeek(Math.max(0, currentTime - 5));
            }}
          >
            <div className="relative h-1.5 w-full rounded-full bg-white/15 transition-all group-hover:h-2 group-active:h-2">
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-[var(--holo-red,#c20c0c)] shadow-[0_0_12px_rgba(194,12,12,0.55)] transition-all"
                style={{ width: `${pct}%` }}
              />
              {/* 拖拽气泡：只在拖拽中出现，跟随当前预览位置 */}
              {dragSeek.isSeeking && (
                <div
                  className="pointer-events-none absolute -top-9 z-20 -translate-x-1/2 -translate-y-1 rounded-full bg-black/80 px-2 py-1 font-mono text-[11px] tabular-nums text-white shadow-lg ring-1 ring-white/15 backdrop-blur-sm"
                  style={{ left: `${pct}%` }}
                >
                  {formatTime(displayTime)}
                </div>
              )}
            </div>
          </div>
          <span className="w-10 shrink-0 font-mono text-[11px] tabular-nums text-white/60 sm:w-11 sm:text-xs">
            {formatTime(duration)}
          </span>
        </div>

        {/* 音质读数：胶囊徽标（与顶栏角标同一视觉语言），音源/引擎留作悬浮诊断 */}
        {props.actualQuality && (
          <div className="mt-1 flex items-center justify-center">
            <span
              title={`实际播放音质 · 音源：${sourceName}${props.engine ? ` · 引擎：${props.engine}` : ""}`}
              className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-white/70 backdrop-blur-sm"
            >
              {QUALITY_OPTIONS.find((o) => o.value === props.actualQuality)?.label ?? props.actualQuality}
            </span>
          </div>
        )}

        <div className="mt-2 flex items-center justify-center gap-2 sm:gap-4">
          {/* 播放模式：图标随模式切换（顺序 / 单曲 / 随机 / 心动），点按循环 */}
          <button
            onClick={onCycleMode}
            className={`flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 backdrop-blur-sm transition hover:bg-white/15 hover:text-white sm:h-9 sm:w-9 ${
              playMode === "heartbeat" ? "animate-pulse text-rose-400" : "text-white/70"
            }`}
            title={MODE_LABEL[playMode]}
            aria-label={MODE_LABEL[playMode]}
          >
            <ModeIcon className="h-5 w-5" />
          </button>
          <button
            onClick={onToggleFav}
            className={`flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 backdrop-blur-sm transition hover:bg-white/15 hover:text-white sm:h-9 sm:w-9 ${
              isFav ? "text-[#ff4d4d]" : "text-white/70"
            }`}
            title={isFav ? "取消收藏" : "收藏"}
            aria-label={isFav ? "取消收藏" : "收藏"}
          >
            <Heart className={`h-5 w-5 ${isFav ? "fill-[#ff4d4d] text-[#ff4d4d]" : ""}`} />
          </button>
          <button
            onClick={onPrev}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/80 backdrop-blur-sm transition hover:bg-white/15 hover:text-white sm:h-9 sm:w-9"
            title="上一首"
            aria-label="上一首"
          >
            <SkipBack className="h-5 w-5 fill-current" />
          </button>
          {/* 播放键：唯一的高饱和实心圆，双层阴影（近距实影 + 主题色外发光）撑起沉浸感 */}
          <button
            onClick={onTogglePlay}
            disabled={isResolving}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--holo-red,#c20c0c)] text-white shadow-[0_10px_30px_rgba(0,0,0,0.55),0_0_28px_color-mix(in_srgb,var(--holo-red,#c20c0c)_45%,transparent)] transition hover:scale-105 active:scale-95 disabled:opacity-40"
            title={isResolving ? "正在解析" : isPlaying ? "暂停" : "播放"}
            aria-label={isResolving ? "正在解析" : isPlaying ? "暂停" : "播放"}
          >
            {isResolving ? (
              <Loader2 className="h-7 w-7 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-7 w-7 fill-current" />
            ) : (
              <Play className="h-7 w-7 translate-x-[2px] fill-current" />
            )}
          </button>
          <button
            onClick={onNext}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/80 backdrop-blur-sm transition hover:bg-white/15 hover:text-white sm:h-9 sm:w-9"
            title="下一首"
            aria-label="下一首"
          >
            <SkipForward className="h-5 w-5 fill-current" />
          </button>
          {/* 播放列表：紧跟「下一首」右侧，与播放条上「队列列表在控制区最右」的惯例一致 */}
          <button
            onClick={() => setQueueOpen((v) => !v)}
            className={`relative flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 backdrop-blur-sm transition hover:bg-white/15 hover:text-white sm:h-9 sm:w-9 ${
              queueOpen ? "text-[var(--holo-red)]" : "text-white/70"
            }`}
            title={`播放列表${queue.length ? ` · 共 ${queue.length} 首` : "（空）"}`}
            aria-label={`播放列表，共 ${queue.length} 首`}
            aria-expanded={queueOpen}
          >
            <ListMusic className="h-5 w-5" />
            {queue.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--holo-fill)] px-1 text-[9px] font-bold leading-none text-white ring-1 ring-black/25">
                {queue.length > 99 ? "99+" : queue.length}
              </span>
            )}
          </button>
        </div>
      </footer>

      <StageQueueSheet
        isOpen={queueOpen}
        onClose={() => setQueueOpen(false)}
        queue={queue}
        currentKey={currentKey}
        isPlaying={isPlaying}
        onPlay={onPlayQueueIndex}
        onRemove={onRemoveQueueIndex}
        onClear={onClearQueue}
        onReorder={onReorderQueue}
      />

      {/* 海报弹层同样以 stageTrack 为准（?stage=1 演示态 track 为 null，条件用 track 会点了不弹） */}
      {posterOpen && stageTrack && (
        <LyricPosterModal
          track={stageTrack}
          lyrics={lyrics}
          activeIndex={activeIndex}
          currentTime={currentTime}
          palette={{
            primary: activeScene.primary,
            secondary: activeScene.secondary,
            accent: activeScene.accent,
            from: activeScene.bgFrom,
            to: activeScene.bgTo,
            name: activeScene.name,
          }}
          onClose={() => setPosterOpen(false)}
        />
      )}

      {/* 歌曲操作面板（快捷图标 + 列表行；结构对标网易云更多菜单 / QQ 歌曲面板）。
          用 stageTrack 而非 track：?stage=1 演示态下 track 为 null、只有 stageTrack 有值，
          否则窄屏顶栏唯一的「更多」按钮点了没反应。 */}
      {trackMenuOpen && stageTrack && (
        <TrackActionSheet
          track={stageTrack}
          isFav={isFav}
          onToggleFav={onToggleFav}
          onCopyLink={() => {
            void navigator.clipboard
              ?.writeText(`在听：${stageTrack.name} - ${stageTrack.artist}（${stageTrack.album || "单曲"}）· ${sourceName} 音源 · MusicHolo`)
              .catch(() => {});
          }}
          onOpenQualitySource={() => {
            setTrackMenuOpen(false);
            setQualitySheetOpen(true);
          }}
          onOpenSettings={onOpenSettings}
          onOpenComments={() => {
            setTrackMenuOpen(false);
            // App 层级导航：进入歌词详情层；Web 歌词面板同屏常显，只切到评论页签
            if (layeredNav) setStageLevel("lyrics");
            setPanel("comments");
          }}
          onOpenPoster={() => {
            setTrackMenuOpen(false);
            setPosterOpen(true);
          }}
          commentCount={commentCount}
          onClose={() => setTrackMenuOpen(false)}
        />
      )}

      {/* 音质与音源切换面板（QQ 音质阶梯 + 聚合器跨平台换源）；stageTrack 同上 */}
      {qualitySheetOpen && stageTrack && props.onChangeQuality && (
        <QualitySourceSheet
          track={stageTrack}
          quality={appSettings.quality}
          actualQuality={props.actualQuality}
          sourceName={sourceName}
          engine={props.engine}
          onQuality={props.onChangeQuality}
          onPlayTrack={props.onPlayTrack ?? (() => {})}
          onClose={() => setQualitySheetOpen(false)}
        />
      )}
    </div>
  );
}
