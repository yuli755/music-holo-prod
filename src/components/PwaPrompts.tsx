"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, X, WifiOff, RefreshCw } from "lucide-react";

/**
 * PWA 应用化提示层
 * ------------------------------------------------------------------
 * 三类提示合一，全部挂在根 layout，不侵入任何业务组件：
 *  ① 安装引导：监听 beforeinstallprompt，延迟到「用户已有交互」再弹（避免首屏拦截）；
 *     iOS 没有该事件 → 展示「分享 → 添加到主屏幕」的手动指引。
 *  ② 更新提示：新 Service Worker 待激活时提示刷新（音乐 App 用户可能一开几天不刷新）。
 *  ③ 离线提示：断网时顶部细条，恢复即消失（播放中链路异常时给用户明确预期）。
 *
 * 红线：这些提示只做 UI，绝不阻断播放、绝不自动刷新页面（会让正在听的歌中断）。
 */

interface BipEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "music-holo-pwa-dismiss";

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

export default function PwaPrompts() {
  const [installEvt, setInstallEvt] = useState<BipEvent | null>(null);
  const [showInstall, setShowInstall] = useState(false);
  const [showIosHint, setShowIosHint] = useState(false);
  const [offline, setOffline] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  /**
   * 沉浸歌词舞台是否正开着。
   *
   * 舞台是 z-[60] 全屏层，而安装浮条是 z-[76]——不抑制的话会压在舞台上面，
   * 挡住歌词与控制区（窄屏尤其明显，Only 一屏就更挤）。
   * LyricStage 开关时派发 holo-stage-open 事件，这里订阅即可，两组件互不 import。
   */
  const [stageOpen, setStageOpen] = useState(false);
  /** 首次引导打开时让位，避免安装浮条与价值主张连续打断用户。 */
  const [guideOpen, setGuideOpen] = useState(false);

  /* ---------- ① 安装引导 ---------- */
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (readDismissed()) return;
    // 已作为独立应用运行（PWA 内）时不再提示
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) return;

    const onBip = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as BipEvent);
      // 延迟到首屏交互之后，避免加载即弹窗伤害体验；只提示一次
      const timer = window.setTimeout(() => setShowInstall(true), 12_000);
      const arm = () => {
        window.clearTimeout(timer);
        window.setTimeout(() => setShowInstall(true), 4_000);
      };
      window.addEventListener("pointerdown", arm, { once: true });
    };
    window.addEventListener("beforeinstallprompt", onBip);

    const onInstalled = () => {
      setShowInstall(false);
      setInstallEvt(null);
    };
    window.addEventListener("appinstalled", onInstalled);

    // iOS Safari：无 beforeinstallprompt，给一次手动指引（仅 iOS 且非独立运行）
    const ua = navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && "ontouchend" in document);
    if (isIos && !standalone) {
      const t = window.setTimeout(() => setShowIosHint(true), 15_000);
      return () => {
        window.clearTimeout(t);
        window.removeEventListener("beforeinstallprompt", onBip);
        window.removeEventListener("appinstalled", onInstalled);
      };
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBip);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const acceptInstall = useCallback(async () => {
    if (!installEvt) return;
    setShowInstall(false);
    try {
      await installEvt.prompt();
      await installEvt.userChoice;
    } catch {
      /* 用户取消或浏览器限制：静默 */
    }
    setInstallEvt(null);
  }, [installEvt]);

  const dismissInstall = useCallback(() => {
    setShowInstall(false);
    setShowIosHint(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* 隐私模式写入失败：忽略 */
    }
  }, []);

  /* ---------- ② 更新提示 ---------- */
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const onControllerChange = () => setUpdateReady(true);
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);

  /* ---------- ③ 离线提示 ---------- */
  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  /* ---------- ④ 沉浸舞台开合：舞台开着就别拿安装浮条去压它 ---------- */
  useEffect(() => {
    const onStage = (e: Event) => {
      const detail = (e as CustomEvent<{ open?: boolean }>).detail;
      setStageOpen(Boolean(detail?.open));
    };
    const onGuide = (e: Event) => {
      const detail = (e as CustomEvent<{ open?: boolean }>).detail;
      setGuideOpen(Boolean(detail?.open));
    };
    window.addEventListener("holo-stage-open", onStage);
    window.addEventListener("holo-guide-open", onGuide);
    return () => {
      window.removeEventListener("holo-stage-open", onStage);
      window.removeEventListener("holo-guide-open", onGuide);
    };
  }, []);

  const applying = useCallback(() => {
    // 用户显式点击才刷新——绝不在播放中自动跳转
    window.location.reload();
  }, []);

  return (
    <>
      {/* 离线条：最顶部一条细提示，不遮挡底部播放控制 */}
      {offline && (
        <div className="fixed inset-x-0 top-0 z-[80] flex h-[calc(1.75rem+env(safe-area-inset-top,0px))] items-center justify-center gap-1.5 bg-amber-500 px-3 pt-[env(safe-area-inset-top,0px)] text-[11px] font-medium text-white shadow-sm">
          <WifiOff className="h-3.5 w-3.5" />
          网络已断开 · 正在播放的歌曲会继续，切歌需联网
        </div>
      )}

      {/* 更新提示：底部浮条，避开播放条 */}
      {updateReady && (
        <div className="fixed inset-x-3 bottom-[calc(var(--holo-mobile-nav-h)+4.25rem+0.5rem)] z-[75] flex items-center gap-2 rounded-xl border border-white/15 bg-[#1b1d2b]/95 px-3 py-2.5 text-white shadow-xl backdrop-blur sm:inset-x-auto sm:right-4 sm:w-80">
          <RefreshCw className="h-4 w-4 shrink-0 text-cyan-300" />
          <span className="min-w-0 flex-1 text-[12px] leading-snug">新版本已就绪，刷新后生效</span>
          <button
            onClick={applying}
            className="shrink-0 rounded-lg bg-[var(--holo-surface)] px-2.5 py-1 text-[11px] font-bold text-[#1b1d2b]"
          >
            刷新
          </button>
          <button onClick={() => setUpdateReady(false)} aria-label="稍后" className="shrink-0 p-1 text-white/60">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 安装引导（Android / 桌面 Chrome）；舞台开着时让位给沉浸体验 */}
      {showInstall && installEvt && !stageOpen && !guideOpen && (
        <div className="fixed inset-x-3 bottom-[calc(var(--holo-mobile-nav-h)+4.25rem+0.5rem)] z-[76] flex items-center gap-2.5 rounded-2xl border border-white/15 bg-[#1b1d2b]/95 p-3 text-white shadow-2xl backdrop-blur sm:inset-x-auto sm:right-4 sm:w-96">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff1e42] via-[#e6005c] to-[#6710db]">
            <Download className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-bold leading-tight">安装到桌面</p>
            <p className="mt-0.5 text-[11px] leading-snug text-white/60">全屏运行 · 锁屏续播 · 一按直达</p>
          </div>
          <button
            onClick={acceptInstall}
            className="shrink-0 rounded-lg bg-[var(--holo-red)] px-3 py-1.5 text-[12px] font-bold text-white"
          >
            安装
          </button>
          <button onClick={dismissInstall} aria-label="不再提示" className="shrink-0 p-1 text-white/50">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 安装引导（iOS Safari 手动指引）；同样在舞台开着时让位 */}
      {showIosHint && !stageOpen && !guideOpen && (
        <div className="fixed inset-x-3 bottom-[calc(var(--holo-mobile-nav-h)+4.25rem+0.5rem)] z-[76] rounded-2xl border border-white/15 bg-[#1b1d2b]/95 p-3.5 text-white shadow-2xl backdrop-blur sm:inset-x-auto sm:right-4 sm:w-96">
          <div className="flex items-start gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff1e42] via-[#e6005c] to-[#6710db]">
              <Download className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-bold leading-tight">添加到主屏幕</p>
              <p className="mt-1 text-[11px] leading-relaxed text-white/65">
                点底部 <span className="font-semibold text-white">分享</span>（方框箭头）→{" "}
                <span className="font-semibold text-white">添加到主屏幕</span>，即可全屏运行并支持锁屏续播。
              </p>
            </div>
            <button onClick={dismissInstall} aria-label="关闭" className="shrink-0 p-1 text-white/50">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
