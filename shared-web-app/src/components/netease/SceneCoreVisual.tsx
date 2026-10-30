"use client";

import React, { useEffect, useRef } from "react";
import { useLyricEnergy, ensureLyricSpectrumRunning, type LyricEnergy } from "@/hooks/useLyricEnergy";
import type { LyricScene } from "@/lib/lyricScene";

/**
 * 场景核心视觉（SceneCoreVisual）
 * ------------------------------------------------------------------
 * 纯 CSS 兜底左视觉：3D 声核 / 星河在 WebGL 不可用或无音频实例时的替代核心。
 * 「某个东西根据音频波动闪烁」由真实频谱驱动：
 *
 *   结构 = 场景核心（盘/环/球三层几何，取自场景三色板）
 *        + 光环旋转（轨道感）
 *        + 中心辉光（呼吸）
 *        + 频谱闪点环（★ 音频闪的「东西」：14 个光点围成环，
 *          低/中/高频能量经 CSS 变量映射到各光点的亮度与缩放）
 *
 * 音频数据：复用全局共享 AnalyserNode（useLyricEnergy，约 20fps），
 * 写成 CSS 变量（--core-bass/-mid/-treble），纯 CSS 消费，零 React 重渲染。
 * 暂停 / 静档 / reduced-motion 时能量归零、旋转静止——回落成安静的静态标志。
 * 形态差异由 data-core 决定（CSS 按场景变形状/配色/闪点排布）。
 */

const SPARKS = 14;

/** 频谱能量 → 核心容器 CSS 变量（约 20fps 直写，绕过 React） */
function useCoreEnergyVars(
  ref: React.RefObject<HTMLDivElement | null>,
  getAudio: (() => HTMLAudioElement | null) | undefined,
  isPlaying: boolean,
  enabled: boolean
): void {
  const energy: { current: LyricEnergy } = useLyricEnergy(getAudio, isPlaying, enabled);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    ensureLyricSpectrumRunning(getAudio);
    const apply = (e: LyricEnergy) => {
      el.style.setProperty("--core-bass", e.bass.toFixed(3));
      el.style.setProperty("--core-mid", e.mid.toFixed(3));
      el.style.setProperty("--core-treble", e.treble.toFixed(3));
      el.style.setProperty("--core-power", e.overall.toFixed(3));
      // 数据就绪标记：CSS 据此决定闪点是否参与闪烁（无音频时保持基线静止）
      el.dataset.live = e.overall > 0.015 || e.bass > 0.015 ? "on" : "off";
    };
    if (!enabled || !isPlaying) {
      apply({ bass: 0, mid: 0, treble: 0, overall: 0 });
      return;
    }
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 50) return;
      last = now;
      apply(energy.current);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ref, getAudio, isPlaying, enabled, energy]);
}

/** 确定性伪随机（闪点角度/大小同一渲染稳定一致） */
function rnd(i: number, salt: number): number {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export default function SceneCoreVisual({
  scene,
  isPlaying,
  getAudio,
  live,
  speed,
  compact = false,
}: {
  /** 当前生效场景（已 resolve，非 auto） */
  scene: LyricScene;
  isPlaying: boolean;
  getAudio?: () => HTMLAudioElement | null;
  /** 动效档是否允许动画（full/lite → true；off → false 静止） */
  live: boolean;
  /** 动效速度倍率（设置 stageAnimSpeed，0.5~2） */
  speed: number;
  /** 紧凑模式（设置面板预览用：小尺寸、无音频联动） */
  compact?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  useCoreEnergyVars(rootRef, compact ? undefined : getAudio, isPlaying, live);

  const sparks = Array.from({ length: SPARKS }, (_, i) => {
    const angle = (i / SPARKS) * 360 + rnd(i, 7) * 14;
    // 半径用 --ring-r（随容器尺寸变化）+ 每颗 ±几 px 抖动；角度固定错落
    const offset = Math.round(rnd(i, 11) * 30 - 12);
    const size = 3 + rnd(i, 13) * 4;
    // 闪点分成三组轮询亮起（组内同步、组间错相 → 镲片响起时「转圈碎闪」）
    const group = i % 3;
    return { angle, offset, size, group, key: i };
  });

  return (
    <div
      ref={rootRef}
      data-core={scene.id}
      data-live={live ? "on" : "off"}
      data-playing={isPlaying ? "true" : "false"}
      className={`scene-core ${compact ? "scene-core-mini" : ""} relative flex items-center justify-center`}
      style={{
        ["--scene-pace" as string]: live ? String(1 / Math.max(0.25, speed)) : undefined,
      }}
      aria-hidden="true"
    >
      {/* 轨道光环（两层，正反方向慢旋 → 空间感） */}
      <span className="scene-core-ring scene-core-ring-a" />
      <span className="scene-core-ring scene-core-ring-b" />
      {/* 场景核心实体：三层几何由 CSS 按 data-core 变形（盘/环/球/核…） */}
      <span className="scene-core-body">
        <i className="scene-core-layer scene-core-layer-back" />
        <i className="scene-core-layer scene-core-layer-mid" />
        <i className="scene-core-layer scene-core-layer-front" />
      </span>
      {/* 中心辉光（低频呼吸 + 中频提亮） */}
      <span className="scene-core-glow" />
      {/* 频谱闪点环：14 个光点围环，随 treble/bass 闪烁 —— 「随音频波动闪烁的东西」 */}
      <span className="scene-core-sparks" data-live={live ? "on" : "off"}>
        {sparks.map((s) => (
          <i
            key={s.key}
            className="scene-core-spark"
            data-g={s.group}
            style={{
              transform: `rotate(${s.angle}deg) translate(0, calc(var(--ring-r, 46%) + ${s.offset}px))`,
              ["--sz" as string]: `${s.size}px`,
              ["--dl" as string]: `${(s.group * 0.42).toFixed(2)}s`,
            }}
          />
        ))}
      </span>
    </div>
  );
}
