"use client";

import React from "react";

import type { MusicInfo } from "@/types/music";
import NebulaBackdrop from "./NebulaBackdrop";
import {
  resolveScene,
  sceneStyleVars,
  SCENE_LIBRARY,
  type LyricScene,
  type LyricSceneId,
} from "@/lib/lyricScene";

/**
 * 歌词场景层（LyricSceneLayer）
 * ------------------------------------------------------------------
 * 把用户选中的场景渲染成实际画面：
 *   · 全屏舞台：背景基调 + 动效元件 + 压暗 + 粒子（完整版）
 *   · 悬浮卡片 / 文档小窗：lite 版（半透明基调 + 少量粒子，不压暗，
 *     避免破坏用户自选的卡片透明度与毛玻璃质感）
 *
 * 实现约束：
 *   · 粒子用确定性伪随机（同一 index 每次渲染一致），避免重渲染时
 *     粒子跳位；全部 CSS keyframes 驱动，无新增 rAF；
 *   · 暂停时整层降低存在感、粒子静止（data-playing="false"）；
 *   · aria-hidden：纯装饰层，读屏器不感知。
 */

/** 确定性伪随机：同一 (i, salt) 永远同值，避免 SSR/CSR 与重渲染抖动 */
function rnd(i: number, salt: number): number {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function particleNodes(scene: LyricScene, count: number): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  for (let i = 0; i < count; i++) {
    const style = {
      left: `${(rnd(i, 1) * 100).toFixed(2)}%`,
      top: `${(rnd(i, 2) * 100).toFixed(2)}%`,
      ["--s"]: `${(3 + rnd(i, 3) * 5).toFixed(1)}px`,
      ["--d"]: `${(6 + rnd(i, 4) * 9).toFixed(1)}s`,
      ["--dl"]: `${(-rnd(i, 5) * 12).toFixed(1)}s`,
      ["--dx"]: `${((rnd(i, 6) - 0.5) * 90).toFixed(1)}px`,
    } as React.CSSProperties;
    nodes.push(<span key={i} style={style} />);
  }
  return nodes;
}

/** 每个粒子类型的节点数（密集感与性能的折中） */
const PARTICLE_COUNT: Record<LyricScene["particle"], number> = {
  star: 16,
  none: 0,
};

export function LyricSceneLayer({
  sceneId,
  track,
  playing,
  lite = false,
  bare = false,
  getAudio,
}: {
  sceneId: LyricSceneId;
  track: MusicInfo | null;
  playing: boolean;
  /** 卡片 / 小窗的轻量模式：压低背景、隐藏压暗层 */
  lite?: boolean;
  /**
   * 裸场景模式（歌词页舞台专用）：只保留场景元素（背景动效元件 / 粒子 /
   * 星云 canvas），基调渐变与压暗层全部透明 —— 整页置底时底下透出的是
   * 页面自身暗底与专辑色晕，场景像“浮”在页面上，而不是盖一层不透明底色。
   */
  bare?: boolean;
  /** 当前播放的音频元素（深空星云 canvas 层读取真实频谱） */
  getAudio?: () => HTMLAudioElement | null;
}) {
  const scene = resolveScene(sceneId, track);
  const vars = sceneStyleVars(scene);
  const count = lite ? Math.min(6, PARTICLE_COUNT[scene.particle]) : PARTICLE_COUNT[scene.particle];

  return (
    <div
      className="holo-scene-root"
      data-scene={scene.id}
      data-lite={lite ? "true" : "false"}
      data-bare={bare ? "true" : "false"}
      data-playing={playing ? "true" : "false"}
      data-drift={scene.hueDrift ? "true" : "false"}
      data-vista="none"
      style={vars}
      aria-hidden="true"
    >
      <div className="holo-scene-base" />
      {/* 背景动效元件：星轨 / 胶片颗粒为纯 CSS；星云走 canvas（NebulaBackdrop） */}
      {scene.backdrop === "nebula" ? (
        <div className="holo-scene-bd holo-scene-bd-nebula">
          <NebulaBackdrop scene={scene} playing={playing} getAudio={getAudio} />
        </div>
      ) : (
        !lite && <div className={`holo-scene-bd holo-scene-bd-${scene.backdrop}`} />
      )}
      <div className="holo-scene-veil" />
      {scene.particle !== "none" && (
        <div className={`holo-scene-pt holo-scene-pt-${scene.particle}`}>{particleNodes(scene, count)}</div>
      )}
    </div>
  );
}

/** 场景库分组（设置面板用）：自动项 + 主视觉/极简两类目 */
export const SCENE_LIBRARY_GROUPS: Array<{
  categoryName: string;
  categoryHint: string;
  items: Array<{ id: LyricSceneId; name: string; hint: string; swatch: [string, string, string] }>;
}> = [
  {
    categoryName: "智能",
    categoryHint: "按曲名歌手线索启发式匹配",
    items: [{ id: "auto", name: "自动", hint: "按曲名/歌手线索启发式匹配，可随时手动改", swatch: ["#8fa8ff", "#c4b5fd", "#fcd34d"] }],
  },
  ...SCENE_LIBRARY.map((cat) => ({
    categoryName: cat.name,
    categoryHint: cat.hint,
    items: cat.scenes.map((s) => ({
      id: s.id as LyricSceneId,
      name: s.name,
      hint: s.hint,
      swatch: [s.primary, s.secondary, s.accent] as [string, string, string],
    })),
  })),
];
