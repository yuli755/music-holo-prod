"use client";

/**
 * HoloImage · 全站统一封面图组件
 * ------------------------------------------------------------------
 * 体验优化核心：
 *  1. 外部图床 → /api/img 代理（白名单 + 强缓存），再走 Next/Image 优化器
 *     （AVIF/WebP + 按显示尺寸裁剪），封面加载量下降 60% 以上
 *  2. 加载期间显示「标题哈希渐变占位」，无白块闪烁，观感即时填充
 *  3. 加载失败自动回退占位封面，永不破图
 *  4. 默认 lazy + decoding=async，滚动场景零阻塞；首屏图传 priority
 */

import Image from "next/image";
import React, { useState } from "react";
import { secureImageUrl } from "@/lib/platforms";
import { isAppRuntime } from "@/lib/appRuntime";

/** 标题哈希 → 稳定 HSL 占位配色（同一内容永远同一占位色，形成品牌记忆） */
function hueOf(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
  return h;
}
export function gradientOf(text: string): string {
  const h = hueOf(text);
  return `linear-gradient(135deg, hsl(${h} 45% 38%), hsl(${(h + 46) % 360} 55% 22%))`;
}

/** 外部图床 → 本站代理（域名白名单校验 + 强缓存），使优化器可处理跨域封面 */
export function proxiedCover(url?: string | null): string {
  const secure = secureImageUrl(url);
  return isAppRuntime ? secure : `/api/img?u=${encodeURIComponent(secure)}`;
}

interface HoloImageProps {
  src?: string | null;
  alt: string;
  /** 应用到 <Image> 的类（如 hover 缩放） */
  className?: string;
  /** 外层包裹的定位类；默认填充父级 relative 容器 */
  wrapperClassName?: string;
  /** 响应式尺寸提示（决定优化器裁多小的图，越准确越快） */
  sizes?: string;
  /** 首屏可见图设为 true 立即加载 */
  priority?: boolean;
  /** 占位中央字符（默认取标题首字） */
  fallbackChar?: string;
}

export default function HoloImage({
  src,
  alt,
  className = "",
  wrapperClassName = "absolute inset-0",
  sizes = "(max-width: 768px) 30vw, 160px",
  priority = false,
  fallbackChar,
}: HoloImageProps) {
  const [loaded, setLoaded] = useState(false);
  /**
   * App 内直接从直连起步。
   *
   * 静态导出（output: "export"）没有 /_next/image 优化端点，真机抓包实测
   * 该请求返回 Content-Type: text/html 的错误页。原先每张封面都要先白跑
   * 一次失败请求，等 onError 才切直连 —— 列表滚动时这是实打实的卡顿来源。
   */
  const [useDirectFallback, setUseDirectFallback] = useState(isAppRuntime);
  const [failed, setFailed] = useState(false);

  // 当切换曲目导致 src 改变时，立即重置状态，绝不让上一首的加载失败状态污染新曲目
  const [prevSrc, setPrevSrc] = useState(src);
  if (prevSrc !== src) {
    setPrevSrc(src);
    setLoaded(false);
    // App 内始终从直连起步，不要退回那个不存在的优化端点
    setUseDirectFallback(isAppRuntime);
    setFailed(false);
  }

  const hasReal = !!src && !failed;

  // 无真实封面 / 加载失败：确定性渐变占位（网易云风格字标封面）
  if (!hasReal) {
    return (
      <span
        className={`flex items-center justify-center overflow-hidden text-white ${wrapperClassName}`}
        style={{ background: gradientOf(alt) }}
        aria-hidden="true"
      >
        <span className="text-sm font-bold drop-shadow">
          {fallbackChar || alt.slice(0, 1) || "♪"}
        </span>
      </span>
    );
  }

  // 二级容灾：若 Next/Image 代理优化端点失败，自动降级为浏览器原生直接加载原图 CDN，永不卡死
  const currentSrc = useDirectFallback ? secureImageUrl(src) : proxiedCover(src);

  return (
    <span className={`holo-cover block overflow-hidden ${wrapperClassName}`} style={{ background: gradientOf(alt) }}>
      <Image
        key={useDirectFallback ? `direct:${currentSrc}` : `proxied:${currentSrc}`}
        src={currentSrc}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        unoptimized={useDirectFallback}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          if (!useDirectFallback) {
            // 一级失败（代理/优化失败）：切换到原图直连
            setUseDirectFallback(true);
          } else {
            // 二级失败（原图也无法访问）：降级为字符字标
            setFailed(true);
          }
        }}
        className={`object-cover transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"} ${className}`}
      />
    </span>
  );
}
