"use client";

import React, { useEffect, useMemo, useRef } from "react";
import type { LyricScene } from "@/lib/lyricScene";
import { useLyricEnergy } from "@/hooks/useLyricEnergy";

interface NebulaBackdropProps {
  scene: LyricScene;
  playing: boolean;
  /** 当前播放的音频元素（读取真实频谱驱动星点闪烁 / 行星辉光） */
  getAudio?: () => HTMLAudioElement | null;
}

/* ---- 颜色工具：hex → rgb 分量（用于 canvas 的 rgba 串） ---- */
function rgbParts(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgba = (hex: string, a: number) => {
  const [r, g, b] = rgbParts(hex);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
};

/** 确定性伪随机（同 seed 同值，避免每次渲染星点跳位） */
function rnd(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

interface Star {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
  layer: number;
}
interface Blob {
  x: number;
  y: number;
  r: number;
  color: string;
  dx: number;
  dy: number;
  speed: number;
}

const STAR_COUNT = 210;
const BLOB_COUNT = 8;

/**
 * 深空星云背景（Nebula Backdrop）
 * ------------------------------------------------------------------
 * 用户要的效果：动态背景星云 + 星球转动 + 周围星星随歌曲音频闪烁。
 * 用 canvas 2D 绘制（不占 WebGL 上下文，与 Holo3D/Galaxy3D 互不抢占），
 * 全部颜色取自当前场景色板，零网络资源：
 *   · 8 团星云做 `lighter` 混合缓慢漂移，亮度随中频呼吸
 *   · 3 层视差星野共 210 颗，闪烁幅度随高频（treble）起伏
 *   · 主行星带明暗terminator、自转云带、背环/前环，辉光随低频（bass）脉动
 *   · 卫星绕行 + 偶发流星
 * 性能红线：~30fps 节流、devicePixelRatio 上限 1.5、hidden 暂停、
 * ResizeObserver 重绘、reduced-motion 下只画一帧静态画面。
 */
export default function NebulaBackdrop({ scene, playing, getAudio }: NebulaBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const energy = useLyricEnergy(getAudio, playing, true);

  // 星野 / 星云 / 行星布局：确定性生成，只在场景变化时重算
  const field = useMemo(() => {
    const stars: Star[] = [];
    for (let i = 0; i < STAR_COUNT; i++) {
      const layer = i % 3; // 0 远 1 中 2 近（视差速度不同）
      stars.push({
        x: rnd(i + 1) * 100,
        y: rnd(i + 101) * 100,
        r: 0.4 + rnd(i + 201) * (layer === 2 ? 1.5 : 0.8),
        phase: rnd(i + 301) * Math.PI * 2,
        speed: 0.4 + rnd(i + 401) * 1.6 + layer * 0.5,
        layer,
      });
    }
    const blobs: Blob[] = [];
    const palette = [scene.primary, scene.secondary, scene.accent, scene.flow.from, scene.flow.to];
    for (let i = 0; i < BLOB_COUNT; i++) {
      blobs.push({
        x: rnd(i + 11) * 100,
        y: rnd(i + 22) * 100,
        r: 26 + rnd(i + 33) * 34,
        color: palette[i % palette.length],
        dx: (rnd(i + 44) - 0.5) * 8,
        dy: (rnd(i + 55) - 0.5) * 6,
        speed: 0.05 + rnd(i + 66) * 0.12,
      });
    }
    return { stars, blobs };
  }, [scene]);

  // 场景色板变化时同步给绘制循环（在 effect 里写，避免渲染期碰 ref）
  const sceneRef = useRef(scene);
  useEffect(() => {
    sceneRef.current = scene;
  }, [scene]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let raf = 0;
    let last = 0;
    let stopped = false;

    const resize = () => {
      const parent = canvas.parentElement;
      const cw = parent?.clientWidth || canvas.clientWidth || 320;
      const ch = parent?.clientHeight || canvas.clientHeight || 320;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = cw;
      h = ch;
      canvas.width = Math.max(1, Math.round(cw * dpr));
      canvas.height = Math.max(1, Math.round(ch * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (t: number) => {
      const s = sceneRef.current;
      const e = energy.current;
      // 能量保底：无音频时也有基础观感（nebula 呼吸 / 星星微闪 / 行星微光）
      const bass = Math.max(0, Math.min(1, e.bass));
      const mid = Math.max(0, Math.min(1, e.mid));
      const treble = Math.max(0, Math.min(1, e.treble));

      /* —— 深空底：场景双色 + 四周压暗 —— */
      const bg = ctx.createLinearGradient(0, 0, w * 0.35, h);
      bg.addColorStop(0, s.bgFrom);
      bg.addColorStop(1, s.bgTo);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      const vign = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.2, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
      vign.addColorStop(0, "rgba(0,0,0,0)");
      vign.addColorStop(1, "rgba(0,0,0,0.55)");
      ctx.fillStyle = vign;
      ctx.fillRect(0, 0, w, h);

      const minSide = Math.min(w, h);

      /* —— 星云团：lighter 混合缓慢漂移，中频提亮 —— */
      ctx.globalCompositeOperation = "lighter";
      for (const b of field.blobs) {
        const bx = (b.x / 100) * w + Math.sin(t * b.speed + b.dx) * (w * 0.02);
        const by = (b.y / 100) * h + Math.cos(t * b.speed * 0.8 + b.dy) * (h * 0.015);
        const br = (b.r / 100) * minSide * 1.15;
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        const alpha = 0.1 + mid * 0.14;
        g.addColorStop(0, rgba(b.color, alpha));
        g.addColorStop(0.45, rgba(b.color, alpha * 0.45));
        g.addColorStop(1, rgba(b.color, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";

      /* —— 星野：3 层视差 + 高频驱动闪烁 —— */
      for (const st of field.stars) {
        const par = 0.4 + st.layer * 0.55;
        const sx = ((st.x + t * par * 0.6) % 100) / 100 * w;
        const sy = st.y / 100 * h;
        const twinkle = reduced ? 0.35 : 0.5 + 0.5 * Math.sin(t * st.speed + st.phase);
        const amp = 0.3 + treble * 1.9;
        const alpha = Math.min(1, (0.16 + twinkle * 0.5) * (st.layer === 0 ? 0.55 : st.layer === 1 ? 0.8 : 1) * amp);
        const r = st.r * (1 + bass * 0.35) * (st.layer === 2 ? 1.15 : 1);
        ctx.fillStyle = st.layer === 2 ? rgba("#ffffff", alpha) : rgba(s.accent, alpha);
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      /* —— 主行星：辉光（低频）→ 背环 → 球体（明暗terminator + 自转云带）→ 前环 —— */
      const pcx = w * 0.74;
      const pcy = h * 0.28;
      const pr = minSide * 0.19;
      const tilt = -0.42;

      // 行星辉光：随低频呼吸
      const glowR = pr * (2.1 + bass * 0.5);
      const glow = ctx.createRadialGradient(pcx, pcy, pr * 0.9, pcx, pcy, glowR);
      glow.addColorStop(0, rgba(s.accent, 0.3 + bass * 0.35));
      glow.addColorStop(0.5, rgba(s.primary, 0.12 + bass * 0.12));
      glow.addColorStop(1, rgba(s.primary, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(pcx, pcy, glowR, 0, Math.PI * 2);
      ctx.fill();

      // 行星环（后半）
      ctx.save();
      ctx.translate(pcx, pcy);
      ctx.rotate(tilt);
      ctx.scale(1, 0.26);
      ctx.strokeStyle = rgba(s.accent, 0.5);
      ctx.lineWidth = pr * 0.14;
      ctx.beginPath();
      ctx.arc(0, 0, pr * 1.55, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = rgba(s.primary, 0.35);
      ctx.lineWidth = pr * 0.07;
      ctx.beginPath();
      ctx.arc(0, 0, pr * 1.85, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 球体
      ctx.save();
      ctx.beginPath();
      ctx.arc(pcx, pcy, pr, 0, Math.PI * 2);
      ctx.clip();
      const body = ctx.createRadialGradient(pcx - pr * 0.38, pcy - pr * 0.42, pr * 0.08, pcx, pcy, pr * 1.08);
      body.addColorStop(0, rgba(s.accent, 0.95));
      body.addColorStop(0.35, rgba(s.primary, 0.85));
      body.addColorStop(0.75, rgba(s.secondary, 0.55));
      body.addColorStop(1, "rgba(4,6,18,0.95)");
      ctx.fillStyle = body;
      ctx.fillRect(pcx - pr, pcy - pr, pr * 2, pr * 2);
      // 自转云带（随时间横向漂移）
      const rot = reduced ? 0 : t * 0.05;
      for (let i = 0; i < 4; i++) {
        const by = pcy - pr * 0.6 + (i * pr * 0.42) + Math.sin(rot + i) * pr * 0.03;
        const bh = pr * (0.1 + rnd(i + 7) * 0.12);
        ctx.fillStyle = rgba(i % 2 ? s.secondary : s.accent, 0.1 + mid * 0.08);
        ctx.beginPath();
        ctx.ellipse(pcx + Math.sin(rot * 0.7 + i * 1.7) * pr * 0.18, by, pr * 0.92, bh, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // 夜面（terminator）：右下压暗
      const night = ctx.createRadialGradient(pcx + pr * 0.55, pcy + pr * 0.6, pr * 0.2, pcx + pr * 0.3, pcy + pr * 0.3, pr * 1.5);
      night.addColorStop(0, "rgba(2,3,10,0.85)");
      night.addColorStop(0.55, "rgba(2,3,10,0.35)");
      night.addColorStop(1, "rgba(2,3,10,0)");
      ctx.fillStyle = night;
      ctx.fillRect(pcx - pr, pcy - pr, pr * 2, pr * 2);
      ctx.restore();

      // 行星环（前半）
      ctx.save();
      ctx.translate(pcx, pcy);
      ctx.rotate(tilt);
      ctx.scale(1, 0.26);
      ctx.strokeStyle = rgba(s.accent, 0.75);
      ctx.lineWidth = pr * 0.14;
      ctx.beginPath();
      ctx.arc(0, 0, pr * 1.55, 0, Math.PI);
      ctx.stroke();
      ctx.strokeStyle = rgba(s.primary, 0.5);
      ctx.lineWidth = pr * 0.07;
      ctx.beginPath();
      ctx.arc(0, 0, pr * 1.85, 0, Math.PI);
      ctx.stroke();
      ctx.restore();

      /* —— 卫星绕行 —— */
      const mAng = reduced ? 2.1 : t * 0.16;
      const mx = pcx + Math.cos(mAng) * pr * 2.5;
      const my = pcy + Math.sin(mAng) * pr * 0.85;
      const mr = minSide * 0.022;
      const moon = ctx.createRadialGradient(mx - mr * 0.4, my - mr * 0.4, mr * 0.1, mx, my, mr);
      moon.addColorStop(0, rgba("#ffffff", 0.9));
      moon.addColorStop(0.6, rgba(s.accent, 0.5));
      moon.addColorStop(1, rgba(s.secondary, 0.15));
      ctx.fillStyle = moon;
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, Math.PI * 2);
      ctx.fill();

      /* —— 偶发流星（约 9s 一颗，从右上向左下划） —— */
      if (!reduced) {
        const cycle = 9;
        const tt = t % cycle;
        if (tt < 0.9) {
          const p = tt / 0.9;
          const x0 = w * (0.15 + p * 0.55);
          const y0 = h * (0.05 + p * 0.35);
          const len = minSide * 0.09;
          const grad = ctx.createLinearGradient(x0, y0, x0 - len, y0 - len * 0.55);
          grad.addColorStop(0, rgba("#ffffff", 0.85 * (1 - p)));
          grad.addColorStop(1, rgba("#ffffff", 0));
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 - len, y0 - len * 0.55);
          ctx.stroke();
        }
      }

      // CSS 变量：把能量同时暴露给 DOM 层（读屏不可见，测试可断言）
      const host = canvas.parentElement;
      if (host) {
        host.style.setProperty("--neb-bass", bass.toFixed(3));
        host.style.setProperty("--neb-mid", mid.toFixed(3));
        host.style.setProperty("--neb-treble", treble.toFixed(3));
        host.dataset.energy = `${bass.toFixed(2)}/${mid.toFixed(2)}/${treble.toFixed(2)}`;
      }
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 33) return; // ~30fps
      last = now;
      drawFrame(now / 1000);
    };

    resize();
    const ro = new ResizeObserver(() => {
      resize();
      drawFrame(last / 1000);
    });
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const onVisibility = () => {
      if (document.hidden) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      } else if (!stopped && !reduced && !raf) {
        raf = requestAnimationFrame(loop);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    if (reduced) {
      drawFrame(0); // 静态一帧
    } else {
      raf = requestAnimationFrame(loop);
    }

    return () => {
      stopped = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [energy, field]);

  return (
    <div
      className="holo-nebula-root"
      style={
        {
          ["--neb-glow"]: scene.accent,
          width: "100%",
          height: "100%",
        } as React.CSSProperties
      }
    >
      <canvas ref={canvasRef} className="holo-nebula-canvas block h-full w-full" aria-hidden="true" />
    </div>
  );
}
