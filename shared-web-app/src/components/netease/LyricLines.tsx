"use client";

import type { CSSProperties } from "react";

import type { LyricChar } from "@/types/music";
import type { FloatingLyricMode } from "@/lib/floatingLyric";

import { LyricFlowText } from "./LyricFlow";

/**
 * 悬浮歌词排版内核：网易云桌面歌词式「整列滑动跟随」
 * ------------------------------------------------------------------
 * 目标手感（对标网易云桌面歌词，而不是「淡出一个再淡入一个」）：
 *   ① 所有行等高、列成一整条「歌词轨」，换行时整条轨道平滑上滑一行 —— 旧句原样
 *      从上边滑出裁剪区、新句从下边滑入，中途两行同时可见，眼睛永远有内容可追，
 *      因此没有「先消失后出现」的延迟感；
 *   ② 当前行叠加逐字卡拉OK 染色（LyricFlowText，rAF 插值），染色在滑动的同时继续推进；
 *   ③ 非当前行只是「变暗」（白 60% / 35%），不虚化、不缩放 —— 景深模糊已被移除，
 *      歌词永远清晰锐利；
 *   ④ 裁剪区高度 = 可见行数 × 行高，single=1 行 / dual=2 行 / multi=3 行（multi 保留
 *      上下边缘渐隐遮罩，只裁边缘像素，不碰文字本身）；
 *   ⑤ 译文模式：主轨只滚动原文，译文钉在裁剪区下方，换行时做一次 240ms 的小滑入。
 *
 * 同一套排版服务三个渲染面：页面内卡片 / 文档画中画悬浮窗（真实 DOM）/ 
 * （画布视频流小窗另有手写交叉淡化，见 FloatingLyric 的 pipSwapRef）。
 */

export interface LyricLinesProps {
  mode: FloatingLyricMode;
  /** 全部歌词行文本（整条轨道渲染所有行，滚动才真实） */
  lines: string[];
  /** 当前行索引；-1 = 前奏未开始 */
  currentIndex: number;
  /** 无歌词时的兜底文案（歌名） */
  fallbackLine: string;
  currentLine: string;
  currentChars?: LyricChar[];
  /** 译文模式钉住的第二行（无译文时退回下一句预告） */
  translationOrNext: string;
  currentTime: number;
  playing: boolean;
  fontSize: number;
  wordWrap: boolean;
  textStroke: boolean;
  wordFlow: boolean;
  /** 滚动跟随：换行时整列平滑上滑一行（关闭则瞬间跳行） */
  slideFollow: boolean;
  /** 主次分明：非当前行按距离分两级压暗（关闭则旁行统一亮度） */
  depthOfField: boolean;
  solid: string;
  preview: string;
  glow: string;
  variant?: "card" | "pip";
}

/** 与网易云一致的「快起缓收」滑动曲线：立即启动、无迟滞，320ms 结束 */
const SLIDE_MS = 320;
const SLIDE_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

export function LyricLines({
  mode,
  lines,
  currentIndex,
  fallbackLine,
  currentLine,
  currentChars,
  translationOrNext,
  currentTime,
  playing,
  fontSize,
  wordWrap,
  textStroke,
  wordFlow,
  slideFollow,
  depthOfField,
  solid,
  preview,
  glow,
  variant = "card",
}: LyricLinesProps) {
  const wrapClass = wordWrap ? "break-words whitespace-normal" : "truncate";
  /** 统一等高行：这是「整列滑动」手感的前提，行高一致滑动才匀速 */
  const lineH = Math.round(fontSize * 1.42);
  const secondarySize = Math.max(12, fontSize - 6);
  /** 可见行数：single=1 / dual=2 / multi=3 / translation=1（译文钉在下方） */
  const visible = mode === "multi" ? 3 : mode === "dual" ? 2 : 1;
  /** 当前行锚在裁剪区的槽位：multi 居中（上方留 1 槽），其余贴顶 */
  const anchor = mode === "multi" ? 1 : 0;

  const hasLyrics = lines.length > 0;
  const displayLines = hasLyrics ? lines : [fallbackLine];
  const effIndex = hasLyrics ? currentIndex : 0;
  /** 整条轨道的 Y 偏移：每换一行恰好移动一个行高，clamp 掉前奏的-1 特例 */
  const trackOffset = hasLyrics ? (anchor - Math.max(effIndex, -1)) * lineH : 0;

  const stroke = textStroke ? "0 2px 4px rgba(0,0,0,0.95)" : undefined;

  const currentEl = (
    <LyricFlowText
      chars={currentChars}
      text={currentLine}
      currentTime={currentTime}
      playing={playing}
      enabled={wordFlow}
      from={solid}
      to={preview}
      className={`font-black tracking-wide ${wrapClass}`}
      style={{
        display: "block",
        fontSize: `${fontSize}px`,
        lineHeight: `${lineH}px`,
        filter: `drop-shadow(0 0 16px ${glow})`,
        textShadow: stroke,
      }}
    />
  );

  return (
    <div data-variant={variant} className="relative">
      <div
        className={`overflow-hidden ${mode === "multi" ? "holo-lyric-mask" : ""}`}
        style={{ height: lineH * visible }}
      >
        <div
          className="holo-lyric-track"
          style={{
            transform: `translateY(${trackOffset}px)`,
            transition: slideFollow ? `transform ${SLIDE_MS}ms ${SLIDE_EASE}` : "none",
          }}
        >
          {displayLines.map((text, i) => {
            const dist = Math.abs(i - effIndex);
            const isCurrent = hasLyrics && i === effIndex;
            return (
              <div
                key={i}
                className={`flex items-center justify-center ${wrapClass}`}
                style={{ height: lineH }}
              >
                {isCurrent ? (
                  currentEl
                ) : (
                  <p
                    className={`whitespace-nowrap font-medium ${wrapClass} ${
                      !depthOfField
                        ? "text-white/60"
                        : dist === 0
                          ? "text-white/60"
                          : dist === 1
                            ? "text-white/60"
                            : "text-white/35"
                    }`}
                    style={{
                      fontSize: `${fontSize}px`,
                      lineHeight: `${lineH}px`,
                      textShadow: stroke,
                    }}
                  >
                    {text}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 译文模式：译文钉在滚动区下方，换行时做一次轻快的小滑入 */}
      {mode === "translation" && translationOrNext && (
        <div
          key={effIndex}
          className={`animate-slide-up mt-1 font-medium text-white/80 ${wrapClass}`}
          style={{
            fontSize: `${secondarySize}px`,
            lineHeight: 1.35,
            textShadow: stroke,
          }}
        >
          {translationOrNext}
        </div>
      )}
    </div>
  );
}
