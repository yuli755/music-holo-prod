import type { NextConfig } from "next";

/**
 * 图片优化：平台封面统一经 /api/img 代理（图床域名白名单 + 7 天强缓存），
 * 再走 Next/Image 优化器（AVIF/WebP 压缩 + 按显示尺寸精确裁剪）。
 * 解决外站原图过大、防盗链 403、跨域无法缓存导致的封面加载缓慢问题。
 */
const nextConfig: NextConfig = {
  /**
   * APK 内嵌页面走静态导出：NEXT_OUTPUT_EXPORT=1 npx next build → out/ →
   * platform-android assets/public（见 docs/plans/2026-10-31-p0-device-runbook.md）。
   * 不设该变量时保持默认 SSR（Docker/本地服务器路径不受影响）。
   *
   * pageExtensions: ["tsx"] —— 静态导出不支持动态 API Route Handler，
   * 而 App 端走 appFetch 本地服务层、不依赖这些 /api 路由；
   * src/app/api 下全部是 route.ts（.ts），其余特殊文件全为 .tsx，
   * 导出模式收窄扩展名即可整体忽略 API，无需移动任何文件。
   */
  ...(process.env.NEXT_OUTPUT_EXPORT === "1"
    ? { output: "export" as const, pageExtensions: ["tsx"] }
    : {}),
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 7, // 优化结果缓存 7 天，二次进入秒开
    qualities: [60, 75, 90],
    localPatterns: [{ pathname: "/api/img" }],
  },
};

export default nextConfig;
