"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { LyricChar } from "@/types/music";

/**
 * 逐字颜色流转（卡拉OK 式染色）
 * ------------------------------------------------------------------
 * 播放到哪个字，哪个字就从「暗色待唱」翻成「主题亮色」；同一个字内部还能
 * 看到颜色从左向右推出的过程（用 background-clip:text 上的双色标渐变实现）。
 *
 * 逐字时间轴的来源：
 *   1) 音源返回的 yrc 逐字歌词（精确，网易需登录 Cookie 才会下发）；
 *   2) 拿不到时由 lrcParser.attachCharTimings 按「行起始 → 下一行起始」的行时长
 *      逐字线性估算 —— 保证任何歌曲都有流动效果，而不是只有卡拉OK 歌曲才生效。
 *
 * 时间平滑：
 *   audio 的 timeupdate 只有约 4Hz，直接用它驱动动画会一跳一跳。
 *   这里用 rAF 在两次 timeupdate 之间按真实流逝时间插值（约 20fps 更新，
 *   兼顾顺滑与渲染开销），暂停时立刻回落到真实进度。
 */

/** 十六进制颜色插值：#rrggbb 之间线性过渡，用于把主题渐变摊到每个字上 */
function mixHex(from: string, to: string, t: number): string {
  const parse = (hex: string) => {
    const h = hex.replace("#", "").trim();
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const n = Number.parseInt(full.slice(0, 6) || "ffffff", 16);
    return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [255, 255, 255];
  };
  const [r1, g1, b1] = parse(from);
  const [r2, g2, b2] = parse(to);
  const mix = (a: number, b: number) => Math.round(a + (b - a) * Math.max(0, Math.min(1, t)));
  return `rgb(${mix(r1, r2)}, ${mix(g1, g2)}, ${mix(b1, b2)})`;
}

/** 在两次 timeupdate 之间用 rAF 插值出平滑的播放时间（约 20fps 刷新） */
function useSmoothTime(currentTime: number, playing: boolean): number {
  const [smooth, setSmooth] = useState(currentTime);
  const anchorRef = useRef({ base: currentTime, at: 0 });

  // 锚点：每次真实进度变化（或播放/暂停切换）都重新对齐，避免暂停期间被算成流逝时间
  useEffect(() => {
    anchorRef.current = { base: currentTime, at: performance.now() };
  }, [currentTime, playing]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      // 20fps 节流：逐字染色的视觉顺滑度足够，同时避免 60fps 重渲染
      if (now - last >= 50) {
        last = now;
        const { base, at } = anchorRef.current;
        setSmooth(base + (now - at) / 1000);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // 暂停时直接用真实进度，不需要平滑
  return playing ? smooth : currentTime;
}

interface LyricFlowTextProps {
  /** 逐字时间轴；缺失时退化为普通静态文本 */
  chars?: LyricChar[];
  /** 原始整行文本（无逐字数据或无障碍朗读时使用） */
  text: string;
  currentTime: number;
  /** 主题渐变的两端颜色（按字序插值，整行仍有渐变观感） */
  from: string;
  to: string;
  /** 未唱到的字颜色 */
  idle?: string;
  playing?: boolean;
  /** 关闭后回退为静态主题渐变（保留整行观感，但不随播放逐字上色） */
  enabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function LyricFlowText({
  chars,
  text,
  currentTime,
  from,
  to,
  idle = "rgba(255,255,255,0.42)",
  playing = true,
  enabled = true,
  className,
  style,
}: LyricFlowTextProps) {
  const time = useSmoothTime(currentTime, playing && enabled);

  const nodes = useMemo(() => {
    if (!enabled || !chars?.length) return null;
    const n = chars.length;
    return chars.map((c, i) => {
      const t = n > 1 ? i / (n - 1) : 0;
      // 三角插值：from → to → from，还原主题渐变的视觉走向
      const active = t < 0.5 ? mixHex(from, to, t * 2) : mixHex(to, from, (t - 0.5) * 2);
      const span = Math.max(0.001, c.end - c.start);
      const p = Math.min(100, Math.max(0, ((time - c.start) / span) * 100));
      return { ch: c.ch, active, p };
    });
  }, [chars, time, from, to, enabled]);

  if (!nodes) {
    // 无逐字数据 / 用户关闭逐字流转：整行静态主题渐变
    return (
      <span
        className={className}
        style={{
          ...style,
          backgroundImage: `linear-gradient(90deg, ${from}, ${to}, ${from})`,
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          color: "transparent",
        }}
      >
        {text}
      </span>
    );
  }

  return (
    <span className={className} style={{ ...style, whiteSpace: "pre-wrap" }} aria-label={text}>
      {nodes.map((n, i) => (
        <span
          key={`${i}-${n.ch}`}
          style={{
            backgroundImage: `linear-gradient(90deg, ${n.active} 0%, ${n.active} ${n.p}%, ${idle} ${n.p}%, ${idle} 100%)`,
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            color: "transparent",
          }}
        >
          {n.ch}
        </span>
      ))}
    </span>
  );
}
