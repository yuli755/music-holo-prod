"use client";

import { useEffect } from "react";

/**
 * PWA Service Worker 注册器
 * ------------------------------------------------------------------
 * 只在生产环境注册（dev 里注册会缓存 HMR chunk，导致热更新错乱）。
 * 挂载于根 layout，整站仅此一处。
 *
 * 设计约束（见 public/sw.js 头注释）：
 * - 核心「听歌链路」（/api/**，含音频流代理 / 解析 / 搜索）完全不经 SW；
 * - SW 只兜「离线打开外壳 + 静态资源秒开」。
 */
export default function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* 注册失败不影响任何功能：无 SW 只是退回普通网页体验 */
      });
    };
    if (document.readyState === "complete") register();
    else {
      window.addEventListener("load", register, { once: true });
      return () => window.removeEventListener("load", register);
    }
  }, []);
  return null;
}
