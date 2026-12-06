import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import GlobalErrorBootstrap from "@/components/GlobalErrorBootstrap";
import ServiceWorkerRegistrar from "@/components/ServiceWorkerRegistrar";
import PwaPrompts from "@/components/PwaPrompts";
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
    <html lang="zh-CN">
      <body className="min-h-screen bg-[var(--holo-surface-hover)] font-sans text-[var(--holo-text-strong)] antialiased">
        {children}
        <GlobalErrorBootstrap />
        <ServiceWorkerRegistrar />
        <PwaPrompts />
      </body>
    </html>
  );
}
