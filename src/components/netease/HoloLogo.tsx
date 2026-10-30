"use client";

import React from "react";

interface HoloLogoProps {
  size?: number;
  className?: string;
}

export default function HoloLogo({ size = 32, className = "" }: HoloLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      width={size}
      height={size}
      className={`shrink-0 transition-transform duration-300 hover:scale-105 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="hlBgVibrant" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ff1e42" />
          <stop offset="42%" stopColor="#e6005c" />
          <stop offset="78%" stopColor="#9d11cc" />
          <stop offset="100%" stopColor="#6710db" />
        </linearGradient>

        <linearGradient id="hlSheen" x1="0%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.4" />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>

        <linearGradient id="hlOrbit" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="35%" stopColor="#00f5d4" />
          <stop offset="70%" stopColor="#ffd166" />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>
      </defs>

      {/* 圆角背景底座（明亮鲜艳） */}
      <rect width="472" height="472" x="20" y="20" rx="118" fill="url(#hlBgVibrant)" />
      <rect width="464" height="464" x="24" y="24" rx="114" fill="none" stroke="#ffffff" strokeWidth="4" strokeOpacity="0.35" />

      {/* 高光漫射 */}
      <path d="M 24 138 C 24 64 64 24 138 24 L 374 24 C 448 24 488 64 488 138 C 360 170 140 180 24 138 Z" fill="url(#hlSheen)" />

      {/* 同心全息音轨 */}
      <circle cx="256" cy="256" r="168" fill="none" stroke="#ffffff" strokeOpacity="0.14" strokeWidth="2.5" />
      <circle cx="256" cy="256" r="132" fill="none" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="2" />
      <circle cx="256" cy="256" r="96" fill="none" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="2" />

      {/* 倾斜全息轨道环 */}
      <g transform="rotate(-28 256 256)">
        <ellipse cx="256" cy="256" rx="200" ry="62" fill="none" stroke="url(#hlOrbit)" strokeWidth="8" strokeDasharray="140 28 80 22 260 25" opacity="0.95" />
        <circle cx="68" cy="256" r="9" fill="#ffffff" />
        <circle cx="444" cy="256" r="8" fill="#00f5d4" />
        <circle cx="340" cy="200" r="6" fill="#ffd166" />
      </g>

      {/* 核心全息「H」与「播放三角」高亮白色图腾 */}
      <g>
        <rect x="146" y="148" width="44" height="216" rx="22" fill="#ffffff" />
        <rect x="322" y="148" width="44" height="216" rx="22" fill="#ffffff" />

        <path d="M 190 236 L 274 196 L 274 316 L 190 276 Z" fill="#ffffff" />
        <path d="M 270 196 L 332 256 L 270 316 Z" fill="#ffffff" />

        {/* 中心微型极光点 */}
        <circle cx="256" cy="256" r="20" fill="#ff1e56" />
        <circle cx="256" cy="256" r="12" fill="#ffffff" />
        <circle cx="256" cy="256" r="5" fill="#00f5d4" />
      </g>

      {/* 星芒发光点 */}
      <circle cx="168" cy="116" r="5" fill="#ffffff" opacity="0.9" />
      <circle cx="344" cy="396" r="5" fill="#00f5d4" opacity="0.9" />
    </svg>
  );
}
