"use client";

import { useEffect } from "react";
import { loadSettings, type HoloScheme } from "@/lib/settings";

/**
 * 明暗外观的应用层
 * ------------------------------------------------------------------
 * 三个来源，优先级从高到低：
 *   1. 用户在设置里锁定 light / dark
 *   2. 跟随系统 prefers-color-scheme
 *   3. 兜底 light
 *
 * 为什么不在 <html> 上直接写死：
 * 服务端不知道用户选了什么，客户端首帧再改会闪白（FOUC）。
 * 所以 layout.tsx 里内联了一段同步脚本，在样式表生效前就把属性写好；
 * 这个组件只负责「用户改设置时立即生效」和「系统主题变化时跟随」。
 */
export function applyScheme(scheme: HoloScheme): void {
  if (typeof document === "undefined") return;
  const resolved =
    scheme === "system"
      ? window.matchMedia?.("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : scheme;
  document.documentElement.setAttribute("data-holo-scheme", resolved);
  // 明暗决定原生控件（滚动条、输入框、日期选择器）的渲染方式
  document.documentElement.style.colorScheme = resolved;
}

export default function ColorSchemeSync({ scheme }: { scheme: HoloScheme }) {
  useEffect(() => {
    /**
     * ?scheme=dark|light 是截图验收用的强制档：
     * 它必须压过用户设置，否则「验收深色」时会被色卡里的浅色偏好覆盖，
     * 截图就永远拍不出另一档。只在显式带参时生效，正常使用完全没有影响。
     */
    const forced = new URLSearchParams(window.location.search).get("scheme");
    if (forced === "dark" || forced === "light") {
      applyScheme(forced);
      return;
    }

    applyScheme(scheme);
    if (scheme !== "system") return;

    // 跟随系统：用户在系统里切换深色时立即响应，不需要重开 App
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = () => applyScheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [scheme]);

  return null;
}

/** 首屏同步脚本（内联到 <head>，在任何 paint 之前执行） */
export const COLOR_SCHEME_BOOTSTRAP = `(function(){try{
var q=new URLSearchParams(location.search).get("scheme");
var s=(q==="dark"||q==="light")?q:(JSON.parse(localStorage.getItem("music-holo-settings-v1")||"{}").colorScheme||"system");
var d=s==="dark"||(s==="system"&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);
var r=d?"dark":"light";
document.documentElement.setAttribute("data-holo-scheme",r);
document.documentElement.style.colorScheme=r;
}catch(e){}})();`;

/** 读取当前设置（供客户端首帧使用；服务端返回 system） */
export function readInitialScheme(): HoloScheme {
  if (typeof window === "undefined") return "system";
  return loadSettings().colorScheme;
}
