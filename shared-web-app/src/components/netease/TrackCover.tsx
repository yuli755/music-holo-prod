"use client";

import React from "react";
import HoloImage from "./HoloImage";

interface TrackCoverProps {
  src?: string | null;
  alt: string;
  className?: string;
  /** 占位封面中央字符（默认取歌名首字） */
  fallbackChar?: string;
}

/** 曲目封面：走 Next/Image 优化管线；无封面时显示确定性渐变字标占位（网易云风格） */
export default function TrackCover({ src, alt, className = "", fallbackChar }: TrackCoverProps) {
  return (
    <HoloImage
      src={src}
      alt={alt}
      wrapperClassName="absolute inset-0"
      className={className}
      sizes="80px"
      fallbackChar={fallbackChar}
    />
  );
}
