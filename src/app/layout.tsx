import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import GlobalErrorBootstrap from "@/components/GlobalErrorBootstrap";
import ServiceWorkerRegistrar from "@/components/ServiceWorkerRegistrar";
import PwaPrompts from "@/components/PwaPrompts";
import FirstRunGuide from "@/components/FirstRunGuide";
import { COLOR_SCHEME_BOOTSTRAP } from "@/components/ColorSchemeSync";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#d72436",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Music Holo · 全息音乐聚合（LX 音源）",
  description: "Music Holo = 实时在线音乐平台聚合器 + LX 兼容自定义音源解析编排器 + 统一播放器与 3D 歌词舞台",
  manifest: "/manifest.json",
  applicationName: "Music Holo",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Music Holo",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icon-192.png",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        {/* 明暗外观必须在首帧前定好，否则深色用户会看到一次白闪。
            脚本读取 localStorage 里的 colorScheme，system 时跟 prefers-color-scheme。
            放在 <head> 里是为了在样式表 paint 之前执行。 */}
        <script dangerouslySetInnerHTML={{ __html: COLOR_SCHEME_BOOTSTRAP }} />
      </head>
      <body className="min-h-screen bg-[var(--holo-surface-hover)] font-sans text-[var(--holo-text-strong)] antialiased">
        {children}
        <GlobalErrorBootstrap />
        <ServiceWorkerRegistrar />
        <FirstRunGuide />
        <PwaPrompts />
      </body>
    </html>
  );
}
