"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  GripHorizontal,
  Lock,
  Unlock,
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Settings2,
  Tv,
  AppWindow,
  Minimize2,
  Maximize2,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import type { LyricChar, LyricLine, MusicInfo } from "@/types/music";
import {
  FLOATING_BG_STYLES as BG_STYLES,
  FLOATING_COLOR_STYLES as COLOR_STYLES,
  FLOATING_FONT_OPTIONS as FONT_OPTIONS,
  FLOATING_POS_STORAGE_KEY as POS_STORAGE_KEY,
  type FloatingLyricSettings,
} from "@/lib/floatingLyric";
import { useSettings } from "@/lib/settings";
import { LyricFlowText } from "./LyricFlow";
import { LyricLines } from "./LyricLines";
import { LyricSceneLayer } from "./LyricScene";
import { resolveScene } from "@/lib/lyricScene";

interface FloatingLyricProps {
  track: MusicInfo | null;
  lyrics: LyricLine[];
  currentTime: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onSeekOffset?: (offsetSec: number) => void;
  /** 打开设置中心「播放与歌词」：悬浮歌词的全部美学配置集中在那里 */
  onOpenSettings?: () => void;
}

/**
 * 画中画「换行交叉淡化」的画面状态。
 * canvas 里没有 CSS 动画，旧句淡出 / 新句淡入必须自己按时间算透明度，
 * 因此要把「上一次换行发生在什么时候、上一句是什么」记下来供绘制时使用。
 */
interface PipSwap {
  /** 换行发生的时刻（performance.now()） */
  at: number;
  /** 新句文本与逐字时间轴 */
  lastText: string;
  lastChars?: LyricChar[];
  /** 旧句文本与逐字时间轴（淡出用） */
  prevText: string;
  prevChars?: LyricChar[];
}

function loadSavedPos(): { x: number; y: number } {
  if (typeof window === "undefined") return { x: 0, y: 90 };
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return { x: 0, y: 90 };
    const p = JSON.parse(raw);
    return typeof p.x === "number" && typeof p.y === "number" ? p : { x: 0, y: 90 };
  } catch {
    return { x: 0, y: 90 };
  }
}

/**
 * 为画中画画布铺设首帧底色
 * 关键避坑：如果 canvas 从未被绘制过，captureStream 不会产生有效视频帧，
 * video.readyState 会永远停留在 HAVE_NOTHING (0)，导致 requestPictureInPicture 永久挂起、无任何报错与反应。
 */
function primePipCanvas(canvas: HTMLCanvasElement) {
  try {
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#0c101c";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  } catch {
    /* 忽略环境不支持 */
  }
}

export default function FloatingLyric({
  track,
  lyrics,
  currentTime,
  isPlaying,
  onTogglePlay,
  onPrev,
  onNext,
  onClose,
  onSeekOffset,
  onOpenSettings,
}: FloatingLyricProps) {
  // 配置统一来自全局设置存储：设置中心改动会实时同步到这里
  const [appSettings, patchAppSettings] = useSettings();
  const settings = appSettings.floating;
  const mediaLyricOn = settings.mediaLyric;
  const setSettings = useCallback(
    (updater: (prev: FloatingLyricSettings) => FloatingLyricSettings) => {
      patchAppSettings({ floating: updater(appSettings.floating) });
    },
    [appSettings.floating, patchAppSettings]
  );

  const [isHovered, setIsHovered] = useState(false);
  /** 触屏设备没有 hover，轻点卡片临时唤出工具栏 */
  const [showToolbar, setShowToolbar] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>(loadSavedPos);
  const [minimized, setMinimized] = useState(false);
  const [isPipActive, setIsPipActive] = useState(false);
  /** 后台保活提示（画中画需用户授权时给出可操作指引） */
  const [bgHint, setBgHint] = useState<string | null>(null);
  /** 跨应用「文档画中画」窗口：真实 DOM 置顶小窗，效果与页面内卡片完全一致 */
  const [docPipWin, setDocPipWin] = useState<Window | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const docPipRef = useRef<Window | null>(null);
  /** 用户是否已经明确拒绝过自动画中画（避免反复弹出授权提示） */
  const autoPipBlockedRef = useRef(false);
  /** 画中画逐字染色的时间锚点：在两次 timeupdate 之间按真实流逝插值 */
  const pipTimeRef = useRef({ base: 0, at: 0, playing: false });
  /** 画中画换行交叉淡化：记录上一句与切换时刻，绘制时做「旧句淡出 / 新句淡入」 */
  const pipSwapRef = useRef<PipSwap>({
    at: 0,
    lastText: "",
    lastChars: undefined,
    prevText: "",
    prevChars: undefined,
  });

  /**
   * 闲置淡出计时：以「最后一次交互 / 最后一次换行」为锚点推导，而不是在 effect 里
   * 同步 setState（那会触发 react-hooks/set-state-in-effect）。每秒 tick 一次让派生值
   * 自然翻转；指针一动就把锚点推到当下并立刻重渲染，做到「一碰即亮」。
   */
  const IDLE_FADE_MS = 7000;
  const lastActivityRef = useRef(0);
  /** 闲置淡出的推导结果存在 state 里：直接在渲染期读 ref 属于不安全访问，
   *  改为每次 tick / 交互时算好写进来（值相同时 React 会自行跳过重渲染） */
  const [idleFaded, setIdleFaded] = useState(false);

  useEffect(() => {
    pipTimeRef.current = { base: currentTime, at: performance.now(), playing: isPlaying };
  }, [currentTime, isPlaying]);

  // 1. 配置写入：统一落到全局设置（设置中心与悬浮窗共用一份）
  const updateSetting = <K extends keyof FloatingLyricSettings>(k: K, v: FloatingLyricSettings[K]) => {
    setSettings((prev) => ({ ...prev, [k]: v }));
  };

  // 2. 坐标记忆与视口安全边界保护
  const updatePos = (nextPos: { x: number; y: number }) => {
    const maxX = typeof window !== "undefined" ? window.innerWidth / 2 - 80 : 500;
    const maxY = typeof window !== "undefined" ? window.innerHeight - 80 : 800;
    const safePos = {
      x: Math.max(-maxX, Math.min(maxX, nextPos.x)),
      y: Math.max(10, Math.min(maxY, nextPos.y)),
    };
    setPos(safePos);
    try {
      localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(safePos));
    } catch {}
  };

  // 3. Esc 解除锁定（配置面板已迁到设置中心，此处只保留快捷解锁）
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && settings.locked) updateSetting("locked", false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.locked]);

  // 5. 自由拖拽（顺带识别「轻点」：触屏没有 hover，轻点唤出工具栏）
  const dragRef = useRef<{ sx: number; sy: number; x: number; y: number; moved: boolean } | null>(null);

  const startDrag = (e: React.PointerEvent) => {
    if (settings.locked) return;
    const target = e.target as HTMLElement;
    if (target.closest("button") || target.closest("input") || target.closest(".no-drag")) return;

    dragRef.current = { sx: e.clientX, sy: e.clientY, x: pos.x, y: pos.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onDragMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.sx;
    const dy = e.clientY - dragRef.current.sy;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragRef.current.moved = true;
    updatePos({ x: dragRef.current.x + dx, y: dragRef.current.y + dy });
  };

  const endDrag = () => {
    if (dragRef.current && !dragRef.current.moved) {
      // 轻点（未拖动）：唤出/收起工具栏，手机上不显示 hover 也能操作
      setShowToolbar((v) => !v);
    }
    dragRef.current = null;
  };

  // 6. 当前歌词定位
  const currentIndex = useMemo(() => {
    let n = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (currentTime >= lyrics[i].time) n = i;
      else break;
    }
    return n;
  }, [lyrics, currentTime]);

  const currentLine = lyrics[currentIndex]?.text || track?.name || "全息音乐沉浸播放中";
  const currentTranslation = lyrics[currentIndex]?.translation || "";
  const currentChars = lyrics[currentIndex]?.chars;
  // 下一句：优先真正的下一句歌词，词穷（最后一句）时退回歌手名，保证双行模式永远有第二行
  const nextLine = lyrics[currentIndex + 1]?.text || track?.artist || "";

  /**
   * 三行瀑布的取行窗口：以当前句为中心取 3 行，并按首尾边界整体平移钳位。
   * ------------------------------------------------------------------
   * 之前是「上一句 / 当前 / 下一句」，歌曲开头没有上一句、结尾没有下一句时会退化成
   * 两行甚至一行，用户切换三行模式后会觉得「切了没变化」。这里改成固定窗口：
   *   起始槽 = clamp(当前句序号 - 1, 0, 总行数 - 3)，然后连续取 3 行，
   * 这样只要歌词不少于 3 行，任何播放位置都稳定显示 3 行（当前句高亮落在窗口中的实际位置）。
   */
  const waterfall = useMemo(() => {
    if (lyrics.length === 0) {
      return [] as Array<{ text: string; isCurrent: boolean }>;
    }
    if (lyrics.length < 3) {
      return lyrics.map((l, i) => ({ text: l.text, isCurrent: i === currentIndex }));
    }
    const start = Math.min(Math.max(currentIndex - 1, 0), lyrics.length - 3);
    return lyrics.slice(start, start + 3).map((l, i) => ({
      text: l.text,
      isCurrent: start + i === currentIndex,
    }));
  }, [currentIndex, lyrics]);

  /** 译文模式的第二行：没有译文时退回下一句预告，避免看起来还是单行 */
  const translationOrNext = currentTranslation || nextLine;

  const colorConfig = COLOR_STYLES[settings.color] || COLOR_STYLES.cyan;
  /**
   * 歌词配色三通道：场景高光双色（默认）优先，回退用户自选歌词色。
   * solid/preview 即卡拉OK 渐变的 from/to；glow 同时驱动光晕与卡片背景辉光。
   */
  const activeScene = resolveScene(appSettings.stageScene, track);
  const lyricSolid = appSettings.lyricSceneColor ? activeScene.flow.from : colorConfig.solid;
  const lyricPreview = appSettings.lyricSceneColor ? activeScene.flow.to : colorConfig.preview;
  const lyricGlow = appSettings.lyricSceneColor ? activeScene.accent : colorConfig.glow;
  const currentFontFamily = FONT_OPTIONS[settings.fontFamily]?.family || FONT_OPTIONS.rounded.family;
  const bgGenerator = BG_STYLES[settings.bgStyle]?.styleGen || BG_STYLES.glass.styleGen;

  /**
   * 整列滑动轨道的全文行序（LyricLines 据此渲染并滚动整条歌词轨）。
   * 无歌词 / 无曲目时退化为单行兜底（歌名），空态不至于整块消失。
   * （旧三行窗口 waterfall 仅剩 canvas 画中画分支还在消费。）
   */
  const lyricTexts = useMemo(
    () => (lyrics.length ? lyrics.map((l) => l.text) : [currentLine]),
    [lyrics, currentLine]
  );

  // 6.5 画中画流预热：组件挂载后立即在后台预热 Canvas 视频流与 metadata
  //     浏览器规定 requestPictureInPicture 必须在「用户直接手势」的瞬时调用栈内发起，
  //     且要求 video 的 metadata 必须已经处于就绪态（readyState >= 1）。
  //     如果在点击回调里临时 new Video 并赋值 srcObject，会导致 metadata 异步等待打破用户手势栈（报 Must be handling a user gesture）
  //     或者立即调用报 Metadata for the video element are not loaded yet。
  //     预热后，用户点击画中画按钮即可在同一手势帧内 0ms 瞬间唤起系统置顶小窗！
  useEffect(() => {
    if (typeof document === "undefined" || !document.pictureInPictureEnabled) return;
    let canvas = pipCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 220;
      pipCanvasRef.current = canvas;
      primePipCanvas(canvas);
    }
    let video = pipVideoRef.current;
    if (!video) {
      video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      pipVideoRef.current = video;
    }
    const stream = (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream?.(30);
    if (stream && !video.srcObject) {
      video.srcObject = stream;
      void video.play().catch(() => {});
    }
  }, []);

  // 7. 画中画（Picture-in-Picture）独立系统桌面小窗
  //    必须与「排版模式」严格联动：单行 / 双行 / 三行瀑布 / 译文 各自渲染不同行数，
  //    否则用户在设置里切换排版后，小窗永远只有一行，看起来「没变化」。
  //    当前句同样做「逐字颜色流转」：先铺暗色整行，再按已唱宽度裁剪叠画亮色。
  useEffect(() => {
    if (!isPipActive) return;
    let canvas = pipCanvasRef.current;
    if (!canvas) {
      const created = document.createElement("canvas");
      created.width = 640;
      created.height = 220;
      pipCanvasRef.current = created;
      canvas = created;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const maxWidth = canvas.width - 56;
    const secondary = "rgba(255,255,255,0.62)";

    /** 超出宽度的长句按像素宽度截断并补省略号，避免溢出小窗 */
    const fit = (text: string, size: number, bold: boolean) => {
      ctx.font = `${bold ? "bold " : ""}${size}px ${currentFontFamily}`;
      let out = text;
      if (ctx.measureText(out).width <= maxWidth) return out;
      while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
        out = out.slice(0, -1);
      }
      return `${out}…`;
    };

    /** 已唱到的像素宽度：按逐字时间轴累加，当前字按进度取部分宽度 */
    const sungWidth = (shown: string, chars: LyricChar[] | undefined, time: number) => {
      if (!chars?.length) return Number.POSITIVE_INFINITY;
      let px = 0;
      let idx = 0;
      for (const c of chars) {
        if (idx >= shown.length) break;
        const cw = ctx.measureText(c.ch).width;
        const span = Math.max(0.001, c.end - c.start);
        if (time >= c.end) {
          px += cw;
        } else if (time > c.start) {
          px += cw * ((time - c.start) / span);
          break;
        } else {
          break;
        }
        idx += 1;
      }
      return px;
    };

    type PipLine = {
      text: string;
      chars?: LyricChar[];
      size: number;
      bold: boolean;
      color: string;
      glow: boolean;
      /** 是否为主行（需要逐字染色与流光） */
      flow?: boolean;
    };

    const draw = (time: number, nowMs: number) => {
      ctx.fillStyle = "#0c101c";
      ctx.fillRect(0, 0, canvas!.width, canvas!.height);

      /**
       * 换行交叉淡化（与卡片上的 holo-lyric-swap 同一节奏）：
       * 检测到当前句变化时记下旧句与切换时刻，绘制时旧句淡出、新句淡入。
       * canvas 里没有 CSS 动画可用，透明度必须自己算；不做的话小窗就是硬切。
       */
      const sw = pipSwapRef.current;
      if (sw.lastText !== currentLine) {
        sw.prevText = sw.lastText;
        sw.prevChars = sw.lastChars;
        sw.lastText = currentLine;
        sw.lastChars = currentChars;
        sw.at = nowMs;
      }
      const FADE_MS = 620;
      const fadeDt = nowMs - sw.at;
      /** 新句淡入：前 34% 完全透明，之后线性升到 1 */
      const swapAlphaIn = !settings.lineFade
        ? 1
        : fadeDt >= FADE_MS
          ? 1
          : fadeDt < FADE_MS * 0.34
            ? 0
            : (fadeDt - FADE_MS * 0.34) / (FADE_MS * 0.66);
      /** 旧句淡出：前 34% 线性降到 0 */
      const swapAlphaOut =
        !settings.lineFade || fadeDt >= FADE_MS * 0.34 || !sw.prevText
          ? 0
          : 1 - fadeDt / (FADE_MS * 0.34);

      const lines: PipLine[] = [];
      switch (settings.mode) {
        case "multi": {
          // 与卡片一致：恒定三行窗口，当前句做逐字染色
          const rows = waterfall.length ? waterfall : [{ text: currentLine, isCurrent: true }];
          const currentSlot = Math.max(
            0,
            rows.findIndex((r) => r.isCurrent)
          );
          rows.forEach((row, i) => {
            const isCur = i === currentSlot;
            lines.push(
              isCur
                ? { text: row.text, chars: currentChars, size: 26, bold: true, color: lyricSolid, glow: true, flow: true }
                : { text: row.text, size: 15, bold: false, color: i < currentSlot ? "rgba(255,255,255,0.45)" : secondary, glow: false }
            );
          });
          break;
        }
        case "translation":
          lines.push({ text: currentLine, chars: currentChars, size: 24, bold: true, color: lyricSolid, glow: true, flow: true });
          if (translationOrNext) lines.push({ text: translationOrNext, size: 16, bold: false, color: "rgba(255,255,255,0.8)", glow: false });
          break;
        case "dual":
          lines.push({ text: currentLine, chars: currentChars, size: 26, bold: true, color: lyricSolid, glow: true, flow: true });
          if (nextLine) lines.push({ text: nextLine, size: 16, bold: false, color: secondary, glow: false });
          break;
        default:
          lines.push({ text: currentLine, chars: currentChars, size: 26, bold: true, color: lyricSolid, glow: true, flow: true });
          break;
      }

      // 垂直居中排版（底部预留 30px 给曲目信息）
      const lineHeightOf = (l: PipLine) => l.size * 1.42;
      const contentHeight = lines.reduce((sum, l) => sum + lineHeightOf(l), 0);
      const availableHeight = canvas!.height - 36;
      let y = Math.max(24, (availableHeight - contentHeight) / 2 + lineHeightOf(lines[0]) / 2);

      for (const line of lines) {
        ctx.font = `${line.bold ? "bold " : ""}${line.size}px ${currentFontFamily}`;
        // 主行优先用逐字文本（与页面卡片的染色完全一致）
        const source = line.flow && line.chars?.length ? line.chars.map((c) => c.ch).join("") : line.text;
        const shown = fit(source, line.size, line.bold);
        const totalW = ctx.measureText(shown).width;

        if (!line.flow) {
          ctx.shadowBlur = 0;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.shadowColor = line.glow ? lyricSolid : "transparent";
          ctx.shadowBlur = line.glow ? 18 : 0;
          ctx.fillStyle = line.color;
          ctx.fillText(shown, canvas!.width / 2, y);
          y += lineHeightOf(line);
          continue;
        }

        // 旧句淡出：换行过渡的 620ms 内，在同一个主行位置画上一句
        if (line.flow && swapAlphaOut > 0 && sw.prevText) {
          const prevSource = sw.prevChars?.length
            ? sw.prevChars.map((c) => c.ch).join("")
            : sw.prevText;
          ctx.save();
          ctx.globalAlpha = swapAlphaOut;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.shadowBlur = 0;
          ctx.fillStyle = "rgba(255,255,255,0.55)";
          ctx.fillText(fit(prevSource, line.size, line.bold), canvas!.width / 2, y);
          ctx.restore();
        }

        // 主行：左对齐定位后分两遍绘制，第二遍按「已唱宽度」裁剪，形成逐字推进
        const x0 = canvas!.width / 2 - totalW / 2;
        ctx.save();
        // 新句淡入：整行（含逐字裁切）统一乘上过渡透明度
        ctx.globalAlpha = line.flow ? swapAlphaIn : 1;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(255,255,255,0.40)";
        ctx.fillText(shown, x0, y);

        const sung = sungWidth(shown, line.chars, time);
        if (sung > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0, y - line.size, Math.min(totalW, sung), line.size * 2.2);
          ctx.clip();
          ctx.shadowColor = lyricSolid;
          ctx.shadowBlur = 18;
          ctx.fillStyle = line.color;
          ctx.fillText(shown, x0, y);
          ctx.restore();
        }
        ctx.restore();
        ctx.textAlign = "center";
        y += lineHeightOf(line);
      }

      // 底部曲目信息（不参与排版居中）
      ctx.shadowBlur = 0;
      ctx.textAlign = "center";
      ctx.font = "12px sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillText(
        fit(`${track?.name || ""} - ${track?.artist || ""}`, 12, false),
        canvas!.width / 2,
        canvas!.height - 20
      );
    };

    // rAF 循环：在两次 timeupdate 之间插值，让逐字推进在画中画里也顺滑。
    // 首帧同样走 rAF 时间戳（而非 performance.now()）：既满足渲染纯度约束，
    // 也保证 draw 拿到的 now 与 rAF 时钟同源，插值不会跳。
    let raf = 0;
    let last = -1;
    const tick = (now: number) => {
      if (now - last >= 50) {
        last = now;
        const { base, at } = pipTimeRef.current;
        const t = pipTimeRef.current.playing ? base + (now - at) / 1000 : base;
        draw(t, now);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    isPipActive,
    currentLine,
    currentChars,
    currentTranslation,
    translationOrNext,
    waterfall,
    nextLine,
    track,
    lyricSolid,
    currentFontFamily,
    settings.mode,
    settings.lineFade,
  ]);

  /**
   * 进入跨应用「文档画中画」小窗（首选通道）
   * ------------------------------------------------------------------
   * 与视频画中画的关键差别：Document Picture-in-Picture 开出来的是一个真实的浏览器窗口，
   * 里面可以放**任意 DOM + CSS**，而不是只能播一段视频流。因此本组件把同一套 React 排版
   * （LyricLines：逐字染色 / 换行淡出淡入 / 景深 / 描边 / 字体）直接 portal 进去，
   * 跨应用置顶时看到的效果与页面内卡片完全一致，不再有 canvas 绘制的近似损失。
   *
   * 约束（必须如实告知用户，不能假装成功）：
   *   ① 需要 Chrome / Edge 116+ 桌面版；② requestWindow 必须由用户手势触发，
   *   所以「切到后台自动弹出」这条路径仍然只能走画布视频画中画。
   */
  const enterDocPip = useCallback(async (): Promise<boolean> => {
    if (typeof window === "undefined") return false;
    const api = (
      window as unknown as {
        documentPictureInPicture?: { requestWindow?: (opts?: { width?: number; height?: number }) => Promise<Window> };
      }
    ).documentPictureInPicture;
    if (!api?.requestWindow) {
      setBgHint("当前浏览器不支持文档画中画（需 Chrome / Edge 116+ 桌面版），已改用画布小窗");
      return false;
    }
    try {
      const win = await api.requestWindow({ width: 560, height: 170 });
      // 把主文档的样式表与主题变量整体搬过去：否则 Tailwind 类与自定义动画在子窗口里全部失效
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          const css = Array.from((sheet as CSSStyleSheet).cssRules)
            .map((rule) => rule.cssText)
            .join("\n");
          const style = win.document.createElement("style");
          style.textContent = css;
          win.document.head.appendChild(style);
        } catch {
          // 跨域样式表读不到 cssRules，退化为直接引用链接
          const href = (sheet as CSSStyleSheet).href;
          if (href) {
            const link = win.document.createElement("link");
            link.rel = "stylesheet";
            link.href = href;
            win.document.head.appendChild(link);
          }
        }
      }
      win.document.documentElement.dataset.holoTheme =
        document.documentElement.dataset.holoTheme || "crimson";
      win.document.title = "Holo · 悬浮歌词";
      win.document.body.style.cssText = "margin:0;padding:0;overflow:hidden;background:#0b0e18;";
      win.addEventListener("pagehide", () => {
        docPipRef.current = null;
        setDocPipWin(null);
      });
      docPipRef.current = win;
      setDocPipWin(win);
      setBgHint(null);
      return true;
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err ?? "");
      setBgHint(
        /gesture|activation|permission|denied|not allowed/i.test(reason)
          ? "浏览器要求用户手势才能开独立悬浮窗，请直接点击此按钮重试"
          : reason
            ? `独立悬浮窗开启失败：${reason}`
            : "独立悬浮窗开启失败，已回退为画布小窗"
      );
      return false;
    }
  }, []);

  const exitDocPip = useCallback(() => {
    try {
      docPipRef.current?.close();
    } catch {
      /* 窗口已关闭 */
    }
    docPipRef.current = null;
    setDocPipWin(null);
  }, []);

  /**
   * 进入系统画中画小窗
   * ------------------------------------------------------------------
   * 这是「切到其他应用/标签页后悬浮歌词依然可见」的唯一可行通道：
   * 浏览器一旦进入后台，页面 DOM 会被挂起 / 隐藏，任何 fixed 悬浮层都不可能
   * 再画在别的应用上面；只有系统级 PiP 窗口是操作系统托管的、可跨应用置顶。
   *
   * @param auto 是否为后台自动触发（自动失败时只给一次可操作提示，不打断播放）
   */
  const enterPip = useCallback(
    async (auto = false): Promise<boolean> => {
      if (typeof document === "undefined") return false;

      // 环境不支持系统画中画（多数手机浏览器）：说明清楚，并把用户引导到锁屏歌词
      if (!document.pictureInPictureEnabled) {
        if (auto && !autoPipBlockedRef.current) {
          autoPipBlockedRef.current = true;
          setBgHint(
            mediaLyricOn
              ? "已切到后台：当前环境不支持跨应用悬浮，歌词已同步到锁屏 / 通知栏媒体控件"
              : "已切到后台：当前环境不支持跨应用悬浮歌词，可在「设置中心 · 播放与歌词」开启锁屏歌词"
          );
        }
        return false;
      }
      if (document.pictureInPictureElement) return true;
      try {
        // 画布仅在缺失时创建并一次性设定尺寸；后续每帧绘制由上方 PiP 绘制 effect 负责，
        // 该 effect 会依据「排版模式」重绘单行 / 双行 / 三行 / 译文布局。
        let canvas = pipCanvasRef.current as
          | (HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream })
          | null;
        if (!canvas) {
          const created = document.createElement("canvas");
          created.width = 640;
          created.height = 220;
          pipCanvasRef.current = created;
          canvas = created;
        }

        let video = pipVideoRef.current;
        if (!video) {
          video = document.createElement("video");
          video.muted = true;
          video.playsInline = true;
          pipVideoRef.current = video;
        }
        // 捕获前必须铺设一帧底色，否则无帧数据流会令 video 元数据无法就绪
        primePipCanvas(canvas);
        const stream = canvas.captureStream ? canvas.captureStream(30) : null;
        if (!stream) {
          if (!auto) setBgHint("当前浏览器不支持 Canvas 视频流捕获（captureStream），无法开启画中画");
          return false;
        }
        if (!video.srcObject) {
          video.srcObject = stream;
        }
        void video.play().catch(() => {});

        // 若 metadata 尚未就绪，极简等待就绪，避免报 "Metadata not loaded"
        if (video.readyState === 0) {
          await new Promise<void>((resolve) => {
            const onMeta = () => {
              video?.removeEventListener("loadedmetadata", onMeta);
              resolve();
            };
            video?.addEventListener("loadedmetadata", onMeta, { once: true });
            setTimeout(resolve, 300);
          });
        }

        const pipPromise = video.requestPictureInPicture();
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("系统未在 3 秒内响应画中画请求（浏览器无响应或安全策略拦截）")), 3500)
        );
        await Promise.race([pipPromise, timeoutPromise]);
        setIsPipActive(true);
        setBgHint(null);
        video.addEventListener(
          "leavepictureinpicture",
          () => {
            setIsPipActive(false);
            pipVideoRef.current = null;
          },
          { once: true }
        );
        return true;
      } catch (err: unknown) {
        setIsPipActive(false);
        const reason = err instanceof Error ? err.message : String(err ?? "");
        if (auto) {
          // 自动触发失败很正常：浏览器要求「用户手势」才允许弹出画中画。
          // 这时不再反复骚扰，而是提示一次如何手动开启。
          if (!autoPipBlockedRef.current) {
            autoPipBlockedRef.current = true;
            setBgHint("浏览器不允许自动弹小窗，点工具栏的「画中画」图标即可让歌词跨应用常驻");
          }
        } else {
          // 手动点击必须给出明确反馈，否则用户只会觉得「点了没反应」
          setBgHint(
            /permission|denied|not allowed|disallow/i.test(reason)
              ? "浏览器拒绝了画中画请求：若本页嵌在 iframe / 应用内预览中，请用新标签页直接打开站点后重试"
              : reason
                ? `画中画开启失败：${reason}`
                : "画中画开启失败，请确认浏览器允许本站显示画中画（Chrome / Edge 桌面版）"
          );
        }
        return false;
      }
    },
    [mediaLyricOn]
  );

  /**
   * 工具栏「跨应用悬浮窗」按钮的总入口。优先级：
   *   ① 已开着文档画中画 → 关闭
   *   ② 文档画中画可用且未关闭该通道 → 开真实 DOM 悬浮窗（效果最好）
   *   ③ 否则回退画布视频流画中画 / 退出视频画中画
   * 「自动弹出」路径不经过这里（无用户手势，Document PiP 会被浏览器拒绝）。
   */
  const togglePip = async () => {
    if (docPipRef.current) {
      exitDocPip();
      return;
    }
    if (document.pictureInPictureElement) {
      try {
        await document.exitPictureInPicture();
      } catch {
        /* 已退出 */
      }
      setIsPipActive(false);
      return;
    }
    if (settings.docPip) {
      const ok = await enterDocPip();
      if (ok) return;
    }
    const fallback = await enterPip(false);
    if (!fallback && !document.pictureInPictureEnabled) {
      setBgHint("当前浏览器不支持画中画小窗，建议使用 Chrome / Edge 桌面版");
    }
  };

  // 后台保活 ①：注册系统媒体控件里的「画中画」入口
  // Chrome 120+ 只要站点注册了 enterpictureinpicture，切标签页/切应用时会自动弹出小窗，
  // 且这条通道自带用户意图豁免，不受「必须用户手势」限制。
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const action = "enterpictureinpicture" as MediaSessionAction;
    const handler = () => {
      void enterPip(true);
    };
    try {
      ms.setActionHandler(action, handler);
    } catch {
      /* 浏览器不认识该 action */
    }
    return () => {
      try {
        ms.setActionHandler(action, null);
      } catch {
        /* 忽略 */
      }
    };
  }, [enterPip]);

  // 后台保活 ②：兜底监听页面可见性变化，能自动则自动
  useEffect(() => {
    if (!settings.autoPip) return;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void enterPip(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [settings.autoPip, enterPip]);

  // 后台保活 ③：提示自动消失
  useEffect(() => {
    if (!bgHint) return;
    const t = globalThis.setTimeout(() => setBgHint(null), 6000);
    return () => globalThis.clearTimeout(t);
  }, [bgHint]);

  // 闲置淡出 ①：锚点重置（换行、播放状态变化都算「有事发生」，不该变暗）。
  // 「点亮」经定时器回调异步落地，避免在 effect 体内同步 setState（会触发级联渲染告警）。
  useEffect(() => {
    lastActivityRef.current = Date.now();
    const t = globalThis.setTimeout(() => setIdleFaded(false), 0);
    return () => globalThis.clearTimeout(t);
  }, [currentIndex, isPlaying, settings.idleFade]);

  // 闲置淡出 ②：每秒 tick，让派生值自然翻转（不在 effect 里同步 setState）
  useEffect(() => {
    if (!settings.idleFade) return;
    const t = globalThis.setInterval(() => {
      const now = Date.now();
      const anchor = lastActivityRef.current;
      setIdleFaded(anchor > 0 && now - anchor > IDLE_FADE_MS);
    }, 1000);
    return () => globalThis.clearInterval(t);
  }, [settings.idleFade]);

  /** 指针一动立刻「点亮」，无需等待下一次 tick */
  const markActive = useCallback(() => {
    lastActivityRef.current = Date.now();
    setIdleFaded(false);
  }, []);

  // 文档画中画窗口若被用户直接关掉（例如把鼠标移到窗口上点 X），pagehide 已处理；
  // 组件卸载时也要收尾，避免留下一个孤立的置顶窗口。
  useEffect(() => {
    return () => {
      try {
        docPipRef.current?.close();
      } catch {
        /* 已关闭 */
      }
    };
  }, []);

  if (!track) return null;

  // 工具栏是否显示（拖动、悬停、触屏轻点都会唤出）
  const toolbarVisible = isHovered || showToolbar;
  /** 闲置淡出：一段无交互且歌词未换行后整块退到背景，悬停 / 指针移动立刻恢复 */
  const idle = settings.idleFade && !isHovered && idleFaded;
  /** 任一跨应用通道开着就算「悬浮中」，工具栏按钮据此高亮 */
  const pipActive = isPipActive || !!docPipWin;

  return (
    <div
      ref={containerRef}
      className={`fixed left-1/2 top-0 z-[58] select-none ${
        settings.locked ? "pointer-events-none" : ""
      }`}
      style={{
        transform: `translate(calc(-50% + ${pos.x}px), ${pos.y}px)`,
        fontFamily: currentFontFamily,
      }}
      onMouseEnter={() => {
        setIsHovered(true);
        markActive();
      }}
      onMouseLeave={() => setIsHovered(false)}
      onMouseMove={markActive}
      onPointerDown={markActive}
    >
      {/* 最小化胶囊 */}
      {minimized ? (
        <div
          onPointerDown={startDrag}
          onPointerMove={onDragMove}
          onPointerUp={endDrag}
          className="flex cursor-move items-center gap-2 rounded-full border border-white/20 bg-[#0d1222]/95 px-4 py-2 shadow-2xl backdrop-blur-2xl transition hover:scale-105"
        >
          <span className="h-2.5 w-2.5 rounded-full animate-ping" style={{ background: lyricSolid }} />
          <span className="max-w-[220px] truncate text-xs font-bold text-white/95">{currentLine}</span>
          <button
            onClick={() => setMinimized(false)}
            className="rounded p-1 text-white/60 hover:bg-white/10 hover:text-white"
            title="展开悬浮歌词"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        /* 完整卡片容器 */
        <div
          data-idle={idle ? "true" : "false"}
          onPointerDown={startDrag}
          onPointerMove={onDragMove}
          onPointerUp={endDrag}
          className={`holo-lyric-shell relative min-w-[350px] max-w-[min(780px,94vw)] rounded-3xl border px-7 py-4 text-center text-white ${
            settings.locked ? "cursor-default" : "cursor-move"
          }`}
          style={bgGenerator(settings.opacity, lyricGlow)}
        >
          {/* 全息扫描微光纹理 */}
          <div className="pointer-events-none absolute inset-0 rounded-3xl bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[var(--holo-surface)]/5 via-transparent to-transparent" />

          {/* 歌词场景层（lite：半透明基调 + 少量粒子，保持卡片毛玻璃质感）——跟随舞台场景总纲 */}
          {settings.sceneFx && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
              <LyricSceneLayer sceneId={appSettings.stageScene} track={track} playing={isPlaying} lite />
            </div>
          )}

          {/* 顶部工具栏（无缝热区覆盖，杜绝移动时误触发关闭） */}
          {!settings.locked && (
            <div
              className={`absolute -top-12 left-1/2 -translate-x-1/2 pb-2 transition-all duration-200 ${
                toolbarVisible ? "opacity-100 translate-y-0 pointer-events-auto" : "opacity-0 translate-y-2 pointer-events-none"
              }`}
            >
              <div className="flex items-center gap-1.5 rounded-full border border-white/20 bg-[#0d1222]/98 px-3.5 py-1.5 shadow-2xl backdrop-blur-xl">
                {/* 拖拽 Handle */}
                <span className="p-1 text-white/50" title="拖拽卡片任意空白区域或此处调整位置">
                  <GripHorizontal className="h-3.5 w-3.5" />
                </span>

                <div className="h-3.5 w-px bg-white/20" />

                {/* 播放控制 */}
                <button
                  onClick={onPrev}
                  className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"
                  title="上一首"
                >
                  <SkipBack className="h-3 w-3" />
                </button>
                <button
                  onClick={onTogglePlay}
                  className="rounded p-1 text-white/95 hover:bg-white/10 hover:text-white"
                  title={isPlaying ? "暂停" : "播放"}
                >
                  {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                </button>
                <button
                  onClick={onNext}
                  className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"
                  title="下一首"
                >
                  <SkipForward className="h-3 w-3" />
                </button>

                {onSeekOffset && (
                  <>
                    <div className="h-3.5 w-px bg-white/20" />
                    <button
                      onClick={() => onSeekOffset(-0.5)}
                      className="rounded p-1 text-white/60 hover:bg-white/10 hover:text-white"
                      title="歌词提前 0.5 秒"
                      aria-label="歌词提前 0.5 秒"
                    >
                      <ChevronsLeft className="h-3 w-3" />
                    </button>
                    <button
                      onClick={() => onSeekOffset(0.5)}
                      className="rounded p-1 text-white/60 hover:bg-white/10 hover:text-white"
                      title="歌词延后 0.5 秒"
                      aria-label="歌词延后 0.5 秒"
                    >
                      <ChevronsRight className="h-3 w-3" />
                    </button>
                  </>
                )}

                <div className="h-3.5 w-px bg-white/20" />

                {/* 系统桌面画中画小窗 / 跨应用 DOM 悬浮窗（优先文档画中画，自动回退画布小窗） */}
                <button
                  onClick={togglePip}
                  className={`rounded p-1 transition ${
                    pipActive ? "bg-cyan-500/30 text-cyan-300" : "text-white/70 hover:bg-white/10 hover:text-white"
                  }`}
                  title={
                    docPipWin
                      ? "关闭跨应用悬浮窗"
                      : "跨应用悬浮窗：跳出浏览器，系统桌面级置顶（优先真实 DOM 小窗，保留逐字染色与淡出效果）"
                  }
                >
                  {docPipWin ? <AppWindow className="h-3 w-3" /> : <Tv className="h-3 w-3" />}
                </button>

                {/* 设置入口：配置已统一收进「设置中心 → 播放与歌词」 */}
                <button
                  onClick={() => onOpenSettings?.()}
                  className="rounded p-1 text-white/70 transition hover:bg-white/10 hover:text-white"
                  title="打开设置中心 · 播放与歌词（字体 / 配色 / 背景 / 排版）"
                >
                  <Settings2 className="h-3 w-3" />
                </button>

                {/* 最小化胶囊 */}
                <button
                  onClick={() => setMinimized(true)}
                  className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"
                  title="最小化为胶囊"
                >
                  <Minimize2 className="h-3 w-3" />
                </button>

                {/* 锁定按钮 */}
                <button
                  onClick={() => updateSetting("locked", true)}
                  className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"
                  title="锁定歌词（鼠标穿透，按 Esc 或右上角图标解锁）"
                >
                  <Unlock className="h-3 w-3" />
                </button>

                {/* 关闭按钮 */}
                <button
                  onClick={onClose}
                  className="rounded p-1 text-white/70 hover:bg-rose-500/30 hover:text-rose-300"
                  title="关闭悬浮歌词"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {/* 锁定态下的解锁按钮 */}
          {settings.locked && (
            <button
              onClick={() => updateSetting("locked", false)}
              className="pointer-events-auto absolute -right-2.5 -top-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-[#101423] text-rose-400 shadow-md ring-1 ring-white/30 transition hover:scale-110 hover:bg-rose-500 hover:text-white"
              title="已锁定（鼠标穿透）点击或按 Esc 键立即解锁"
            >
              <Lock className="h-3.5 w-3.5" />
            </button>
          )}

          {/* 歌词主渲染区：网易云式整列滑动跟随 + 逐字染色（卡片 / 文档悬浮窗同源） */}
          <div className="transition-all duration-300">
            <LyricLines
              mode={settings.mode}
              lines={lyricTexts}
              currentIndex={currentIndex}
              fallbackLine={currentLine}
              currentLine={currentLine}
              currentChars={currentChars}
              translationOrNext={translationOrNext}
              currentTime={currentTime}
              playing={isPlaying}
              fontSize={settings.fontSize}
              wordWrap={settings.wordWrap}
              textStroke={settings.textStroke}
              wordFlow={settings.wordFlow}
              slideFollow={settings.lineFade}
              depthOfField={settings.depthOfField}
              solid={lyricSolid}
              preview={lyricPreview}
              glow={lyricGlow}
              variant="card"
            />
          </div>

          {/* 后台保活提示（自动画中画需授权时给出可操作指引） */}
          {bgHint && (
            <div className="animate-fade-in absolute left-1/2 top-full z-[59] mt-2 w-max max-w-[86vw] -translate-x-1/2 rounded-full border border-cyan-300/30 bg-[#0c1020]/95 px-3.5 py-1.5 text-[11px] leading-snug text-cyan-100 shadow-2xl backdrop-blur-xl">
              {bgHint}
            </div>
          )}
        </div>
      )}

      {/* 跨应用「文档画中画」悬浮窗内容：与页面内卡片共用同一套 React 排版，
          整列滑动跟随 / 逐字染色 / 描边在系统置顶窗口里原样保留。 */}
      {docPipWin &&
        createPortal(
          <div className="holo-pip-surface" style={{ fontFamily: currentFontFamily }}>
            {/* 歌词场景层（lite）：小窗与页面内卡片 / 全屏舞台共用同一场景总纲 */}
            {settings.sceneFx && (
              <LyricSceneLayer sceneId={appSettings.stageScene} track={track} playing={isPlaying} lite />
            )}
            <LyricLines
              mode={settings.mode}
              lines={lyricTexts}
              currentIndex={currentIndex}
              fallbackLine={currentLine}
              currentLine={currentLine}
              currentChars={currentChars}
              translationOrNext={translationOrNext}
              currentTime={currentTime}
              playing={isPlaying}
              fontSize={settings.fontSize}
              wordWrap={true}
              textStroke={settings.textStroke}
              wordFlow={settings.wordFlow}
              slideFollow={settings.lineFade}
              depthOfField={settings.depthOfField}
              solid={lyricSolid}
              preview={lyricPreview}
              glow={lyricGlow}
              variant="pip"
            />
            <div className="holo-pip-track">
              {track.name}
              {track.artist ? ` · ${track.artist}` : ""}
              {isPlaying ? "" : " · 已暂停"}
            </div>
          </div>,
          docPipWin.document.body
        )}
    </div>
  );
}
