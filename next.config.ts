import type { NextConfig } from "next";

/**
 * 图片优化：平台封面统一经 /api/img 代理（图床域名白名单 + 7 天强缓存），
 * 再走 Next/Image 优化器（AVIF/WebP 压缩 + 按显示尺寸精确裁剪）。
 * 解决外站原图过大、防盗链 403、跨域无法缓存导致的封面加载缓慢问题。
 */
const nextConfig: NextConfig = {
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 7, // 优化结果缓存 7 天，二次进入秒开
    qualities: [60, 75, 90],
    localPatterns: [{ pathname: "/api/img" }],
  },
};

export default nextConfig;
