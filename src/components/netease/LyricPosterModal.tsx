"use client";

import React, { useEffect, useRef, useState } from "react";
import { X, ImageDown, Loader2, RefreshCw } from "lucide-react";
import type { LyricLine, MusicInfo } from "@/types/music";
import { formatTime } from "@/lib/lrcParser";

interface LyricPosterModalProps {
  track: MusicInfo;
  lyrics: LyricLine[];
  activeIndex: number;
  currentTime: number;
  /** 场景色板（与歌词页同源） */
  palette: { primary: string; secondary: string; accent: string; from: string; to: string; name: string };
  onClose: () => void;
}

const W = 1080;
const H = 1440;

/** hex → rgba 字符串（支持 3/6 位） */
function rgba(hex: string, a: number): string {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c[0] + c[0]).join("");
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return `rgba(255,255,255,${a})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** 加载封面；失败返回 null（海报退化为纯场景渐变，依然完整） */
function loadCover(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `/api/img?u=${encodeURIComponent(url)}`;
  });
}

/** 按宽度手动折行（canvas 无 measureText 换行原语） */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const ch of text) {
    if (ctx.measureText(cur + ch).width > maxWidth && cur) {
      lines.push(cur);
      cur = ch;
    } else {
      cur += ch;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** 海报模版：全息（默认）/ 极简诗意 / 复古磁带 */
export type PosterTemplate = "holo" | "minimal" | "retro";

export const POSTER_TEMPLATES: Array<{ id: PosterTemplate; label: string; hint: string }> = [
  { id: "holo", label: "全息", hint: "场景渐变 + 星点 + 封面居中" },
  { id: "minimal", label: "极简", hint: "纯黑留白 · 衬线大字 · 细线框" },
  { id: "retro", label: "磁带", hint: "暖纸色 + 磁带轴 + 手写感字体" },
];

/** 主绘制：按模版分发 */
async function drawPoster(
  canvas: HTMLCanvasElement,
  track: MusicInfo,
  activeLines: LyricLine[],
  palette: LyricPosterModalProps["palette"],
  currentTime: number,
  template: PosterTemplate
): Promise<void> {
  if (template === "minimal") return drawMinimalPoster(canvas, track, activeLines, currentTime);
  if (template === "retro") return drawRetroPoster(canvas, track, activeLines, currentTime);
  return drawHoloPoster(canvas, track, activeLines, palette, currentTime);
}

/** 主绘制：场景渐变底 + 噪点星点 + 封面 + 当前句歌词（多行） + 曲目信息 + 页脚 */
async function drawHoloPoster(
  canvas: HTMLCanvasElement,
  track: MusicInfo,
  activeLines: LyricLine[],
  palette: LyricPosterModalProps["palette"],
  currentTime: number
): Promise<void> {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = W;
  canvas.height = H;

  // —— 背景：场景双色对角渐变 + 顶部高光弧 ——
  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, palette.from);
  bg.addColorStop(1, palette.to);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, H * 0.3, 60, W / 2, H * 0.3, W * 0.9);
  glow.addColorStop(0, rgba(palette.accent, 0.22));
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // —— 程序化星点/颗粒（固定种子，导出稳定） ——
  let seed = 20240601;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 130; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = rnd() * 1.6 + 0.4;
    ctx.fillStyle = rgba(i % 3 === 0 ? palette.accent : "#ffffff", 0.05 + rnd() * 0.16);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // —— 封面（居中，圆角 + 场景色描边） ——
  const coverSize = 560;
  const cx = (W - coverSize) / 2;
  const cy = 168;
  let coverDrawn = false;
  if (track.picUrl) {
    const img = await loadCover(track.picUrl);
    if (img) {
      try {
        const r = 36;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(cx, cy, coverSize, coverSize, r);
        ctx.clip();
        // 居中裁成正方形
        const side = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, cx, cy, coverSize, coverSize);
        ctx.restore();
        coverDrawn = true;
      } catch {
        coverDrawn = false; // 画布被污染等异常：退化为渐变占位
      }
    }
  }
  if (!coverDrawn) {
    const ph = ctx.createLinearGradient(cx, cy, cx + coverSize, cy + coverSize);
    ph.addColorStop(0, rgba(palette.primary, 0.5));
    ph.addColorStop(1, rgba(palette.secondary, 0.35));
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cx, cy, coverSize, coverSize, 36);
    ctx.fill();
    ctx.restore();
  }
  ctx.strokeStyle = rgba(palette.accent, 0.65);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(cx - 2, cy - 2, coverSize + 4, coverSize + 4, 38);
  ctx.stroke();
  // 封面下方的场景色反光
  const refl = ctx.createLinearGradient(0, cy + coverSize, 0, cy + coverSize + 120);
  refl.addColorStop(0, rgba(palette.accent, 0.18));
  refl.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = refl;
  ctx.fillRect(cx - 60, cy + coverSize, coverSize + 120, 120);

  // —— 曲目信息 ——
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.96)";
  ctx.font = '700 56px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  const title = track.name.length > 18 ? `${track.name.slice(0, 18)}…` : track.name;
  ctx.fillText(title, W / 2, cy + coverSize + 84);
  ctx.fillStyle = "rgba(255,255,255,0.62)";
  ctx.font = '400 32px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  const artist = track.artist.length > 24 ? `${track.artist.slice(0, 24)}…` : track.artist;
  ctx.fillText(artist, W / 2, cy + coverSize + 136);

  // —— 分隔线（场景渐变） ——
  const lineY = cy + coverSize + 180;
  const lg = ctx.createLinearGradient(W * 0.22, 0, W * 0.78, 0);
  lg.addColorStop(0, "rgba(255,255,255,0)");
  lg.addColorStop(0.5, rgba(palette.accent, 0.8));
  lg.addColorStop(1, "rgba(255,255,255,0)");
  ctx.strokeStyle = lg;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W * 0.22, lineY);
  ctx.lineTo(W * 0.78, lineY);
  ctx.stroke();

  // —— 当前句歌词（主句 + 前两句做上下文，字号递减） ——
  const lyricStart = lineY + 76;
  const main = activeLines[activeLines.length - 1];
  const context = activeLines.slice(0, -1);
  let y = lyricStart;
  ctx.font = '400 34px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  for (const l of context) {
    ctx.fillStyle = "rgba(255,255,255,0.42)";
    ctx.fillText(l.text, W / 2, y);
    y += 52;
  }
  if (main) {
    ctx.font = '700 54px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    const rows = wrapText(ctx, main.text, W - 176);
    const grad = ctx.createLinearGradient(W * 0.2, 0, W * 0.8, 0);
    grad.addColorStop(0, palette.primary);
    grad.addColorStop(1, palette.secondary);
    ctx.fillStyle = grad;
    ctx.shadowColor = rgba(palette.accent, 0.55);
    ctx.shadowBlur = 26;
    for (const row of rows.slice(0, 3)) {
      ctx.fillText(row, W / 2, y + 10);
      y += 74;
    }
    ctx.shadowBlur = 0;
    if (main.translation) {
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.font = '400 28px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      ctx.fillText(main.translation.slice(0, 46), W / 2, y + 14);
    }
  }

  // —— 页脚：进度 + 场景名 + 品牌 ——
  ctx.fillStyle = "rgba(255,255,255,0.4)";
  ctx.font = '400 26px ui-monospace, "SF Mono", Consolas, monospace';
  ctx.fillText(`${formatTime(currentTime)} / ${formatTime(track.duration)}`, W / 2, H - 128);
  ctx.fillStyle = "rgba(255,255,255,0.66)";
  ctx.font = '600 30px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.fillText(`· ${palette.name} 场景 ·`, W / 2, H - 82);
  ctx.font = '700 26px ui-monospace, "SF Mono", Consolas, monospace';
  ctx.fillStyle = "rgba(255,255,255,0.32)";
  ctx.fillText("MUSIC HOLO", W / 2, H - 40);
}

/** 极简诗意：纯黑留白 + 细线框 + 衬线大字，配一句翻译 */
async function drawMinimalPoster(
  canvas: HTMLCanvasElement,
  track: MusicInfo,
  activeLines: LyricLine[],
  currentTime: number
): Promise<void> {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = W;
  canvas.height = H;

  ctx.fillStyle = "#0a0a0f";
  ctx.fillRect(0, 0, W, H);

  // 细线框：留白即设计
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 56, W - 112, H - 112);

  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.42)";
  ctx.font = '400 24px ui-monospace, "SF Mono", Consolas, monospace';
  ctx.fillText("L Y R I C S", W / 2, 136);

  const main = activeLines[activeLines.length - 1];
  if (main) {
    ctx.fillStyle = "#f5f5f7";
    ctx.font = '600 62px "Songti SC", "Source Han Serif SC", "STSong", serif';
    const rows = wrapText(ctx, main.text, W - 240).slice(0, 3);
    let y = H * 0.42 - (rows.length - 1) * 42;
    for (const row of rows) {
      ctx.fillText(row, W / 2, y);
      y += 92;
    }
    if (main.translation) {
      ctx.fillStyle = "rgba(255,255,255,0.48)";
      ctx.font = '400 28px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      ctx.fillText(main.translation.slice(0, 46), W / 2, y + 18);
    }
  }

  ctx.fillStyle = "rgba(255,255,255,0.8)";
  ctx.font = '600 34px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.fillText(track.name, W / 2, H - 236);
  ctx.fillStyle = "rgba(255,255,255,0.42)";
  ctx.font = '400 26px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.fillText(`${track.artist} · ${formatTime(currentTime)} / ${formatTime(track.duration)}`, W / 2, H - 186);
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.font = '700 22px ui-monospace, "SF Mono", Consolas, monospace';
  ctx.fillText("MUSIC HOLO", W / 2, H - 96);
}

/** 复古磁带：暖纸色 + 颗粒 + 虚线框 + 两个磁带轴 */
async function drawRetroPoster(
  canvas: HTMLCanvasElement,
  track: MusicInfo,
  activeLines: LyricLine[],
  currentTime: number
): Promise<void> {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = W;
  canvas.height = H;

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#f2e5cf");
  bg.addColorStop(1, "#e2cfae");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 纸面颗粒（固定种子，导出稳定）
  let seed = 20240101;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 700; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    ctx.fillStyle = `rgba(90,70,45,${0.015 + rnd() * 0.045})`;
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = "rgba(90,70,45,0.42)";
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 10]);
  ctx.strokeRect(54, 54, W - 108, H - 108);
  ctx.setLineDash([]);

  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(90,70,45,0.75)";
  ctx.font = '700 26px ui-monospace, "SF Mono", Consolas, monospace';
  ctx.fillText("♪  S I D E   A", W / 2, 136);

  const main = activeLines[activeLines.length - 1];
  if (main) {
    ctx.fillStyle = "#3a2d1f";
    ctx.font = '600 56px "KaiTi", "STKaiti", "Songti SC", serif';
    const rows = wrapText(ctx, main.text, W - 220).slice(0, 4);
    let y = H * 0.33;
    for (const row of rows) {
      ctx.fillText(row, W / 2, y);
      y += 84;
    }
    if (main.translation) {
      ctx.fillStyle = "rgba(70,55,35,0.6)";
      ctx.font = '400 28px "KaiTi", "STKaiti", serif';
      ctx.fillText(main.translation.slice(0, 42), W / 2, y + 14);
    }
  }

  // 磁带双轴
  for (const rx of [W / 2 - 150, W / 2 + 150]) {
    const ry = H - 336;
    ctx.strokeStyle = "rgba(90,70,45,0.5)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(rx, ry, 44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rx, ry, 12, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = "#3a2d1f";
  ctx.font = '700 36px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.fillText(track.name, W / 2, H - 190);
  ctx.fillStyle = "rgba(70,55,35,0.66)";
  ctx.font = '400 26px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.fillText(`${track.artist} · ${formatTime(currentTime)}`, W / 2, H - 140);
  ctx.fillStyle = "rgba(70,55,35,0.38)";
  ctx.font = '700 22px ui-monospace, "SF Mono", Consolas, monospace';
  ctx.fillText("MUSIC HOLO", W / 2, H - 88);
}

/**
 * 歌词海报：把当前曲目 + 当前句歌词渲染成 1080×1440 可分享图片。
 * 配色取自当前歌词场景；封面走站内 /api/img 代理（同源 + CORS 头，画布不被污染）。
 * 导出为 PNG 下载；全程本地 canvas 绘制，无第三方水印服务。
 */
export default function LyricPosterModal({ track, lyrics, activeIndex, currentTime, palette, onClose }: LyricPosterModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(true);
  const [tainted, setTainted] = useState(false);
  /** 海报模版：切换即重绘（canvas 全量重画，成本可忽略） */
  const [template, setTemplate] = useState<PosterTemplate>("holo");

  // 上下文里的歌词窗口：当前句 + 前两句
  const activeLines = lyrics.slice(Math.max(0, activeIndex - 2), Math.max(0, activeIndex) + 1).filter((l) => l.text);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    setBusy(true);
    void (async () => {
      await drawPoster(canvas, track, activeLines, palette, currentTime, template);
      if (!cancelled) setBusy(false);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, activeIndex, palette.from, template]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const download = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const url = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      const tplLabel = POSTER_TEMPLATES.find((t) => t.id === template)?.label ?? "全息";
      a.download = `${track.name}-${track.artist}-歌词海报-${tplLabel}.png`;
      a.click();
    } catch {
      setTainted(true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="歌词海报"
    >
      <div
        className="flex max-h-full w-full max-w-[520px] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#12101a] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-white">歌词海报</div>
            <div className="truncate text-[11px] text-white/50">1080 × 1440 · 场景配色「{palette.name}」· 本地生成</div>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
            aria-label="关闭海报"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex items-center gap-1 border-b border-white/10 px-4 py-2">
          <span className="mr-1 text-[10px] font-semibold text-white/40">模版</span>
          {POSTER_TEMPLATES.map((t) => (
            <button
              key={t.id}
              onClick={() => setTemplate(t.id)}
              title={t.hint}
              aria-pressed={template === t.id}
              className={`rounded-full px-3 py-1 text-[11px] transition ${
                template === t.id
                  ? "bg-[var(--holo-surface)] text-[#12101a] font-bold"
                  : "bg-white/10 text-white/70 hover:bg-white/20"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative min-h-0 flex-1 overflow-auto p-4">
          <canvas
            ref={canvasRef}
            className="mx-auto block w-full rounded-xl shadow-[0_10px_60px_rgba(0,0,0,0.5)]"
            style={{ aspectRatio: "3 / 4" }}
          />
          {busy && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/40">
              <Loader2 className="h-7 w-7 animate-spin text-white/80" />
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-white/10 px-4 py-3">
          <span className="text-[11px] text-white/45">
            {tainted ? "封面跨域受限，重试或下载渐变版" : "1080 × 1440 PNG · 本地生成；分享由下载后系统或用户完成"}
          </span>
          <div className="flex gap-2">
            {tainted && (
              <button
                onClick={() => {
                  setTainted(false);
                  const c = canvasRef.current;
                  if (c) void drawPoster(c, track, activeLines, palette, currentTime, template);
                }}
                className="flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-xs text-white/80 hover:bg-white/20"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                重试
              </button>
            )}
            <button
              onClick={download}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-full bg-[var(--holo-fill)] px-4 py-1.5 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-50 [&_svg]:inline"
            >
              <ImageDown className="inline h-3.5 w-3.5" />
              下载海报
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
