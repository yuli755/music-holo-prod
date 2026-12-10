"use client";

import { useSyncExternalStore } from "react";

/**
 * 在线状态订阅
 * ------------------------------------------------------------------
 * 弱网/断网是「取不到歌曲资料」最常见的诱因，但界面此前没有任何提示，
 * 用户只会看到「搜索没结果」「播放失败」，很难判断是不是自己网络的问题。
 *
 * 用 useSyncExternalStore 而不是 useEffect + setState：
 *   1. 这是 React 为「订阅外部系统」提供的标准 API，SSR 安全；
 *   2. 服务端快照固定为 true，避免首屏渲染与 hydration 不一致。
 */
function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

const getSnapshot = (): boolean =>
  typeof navigator === "undefined" ? true : navigator.onLine !== false;

/** 服务端渲染时假定在线：离线横幅只在客户端出现 */
const getServerSnapshot = (): boolean => true;

export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
