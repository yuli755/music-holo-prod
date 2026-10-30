"use client";

import { useEffect } from "react";
import { errorTracker } from "@/lib/errorTracker";
import { classifyTransportError } from "@/lib/errorClassify";
import { clearReloadMark, decideChunkRecovery } from "@/lib/chunkLoad";

/**
 * 全局错误兜底装配器 —— 错误隔离第 1 层
 * ------------------------------------------------------------------
 * 一次性把三条"没人接的错误"接住并记账，避免它们变成静默丢失或整页崩溃：
 *   · window 的 `error`（同步未捕获异常，含资源加载失败）
 *   · window 的 `unhandledrejection`（Promise 漏网 —— 本项目音频链路里很常见）
 *   · 分片（chunk）加载失败的自愈（L3 的触发端：在线且确属 chunk 问题 → 整页重载一次）
 *
 * 同时暴露 `window.__ERROR_TRACKER__`（只读快照 + 手动记录 + 上报通道注册），
 * 供 Sentry / 自建埋点接入，也让线上排障能在控制台一行取到全站异常账本。
 *
 * 只负责"兜住 + 记账 + 自愈"，**不弹任何 UI**：面向用户的提示仍由各服务层
 * 与错误边界负责，避免后台噪声打断正在听歌的用户。挂载于根 layout，整站仅一处。
 */
export default function GlobalErrorBootstrap() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    type WindowWithError = Window & { __ERROR_TRACKER__?: unknown };
    const w = window as WindowWithError;
    if (!w.__ERROR_TRACKER__) {
      w.__ERROR_TRACKER__ = {
        /** 手动记录（业务代码想把"软失败"也进账时用） */
        record: (message: unknown, source = "manual") => errorTracker.push({ message, source }),
        /** 全量快照 */
        snapshot: () => errorTracker.snapshot(),
        /** 接入上报通道（Sentry.captureException 等），返回取消函数 */
        registerReporter: (fn: (entry: unknown) => void) =>
          errorTracker.registerReporter(fn as Parameters<typeof errorTracker.registerReporter>[0]),
        /** 清账（仅测试/排障用） */
        clear: () => errorTracker.clear(),
      };
    }

    const isChunkFailure = (msg: string) => classifyTransportError(msg) === "chunk";

    const tryRecoverFromChunkFailure = (text: string) => {
      const decision = decideChunkRecovery(text, {
        isOffline: navigator.onLine === false,
        path: window.location.pathname,
        now: Date.now(),
        store: (() => {
          try {
            return window.sessionStorage;
          } catch {
            return null; // 隐私模式等
          }
        })(),
      });
      if (decision === "reload") {
        console.warn("[error-isolation] 页面资源加载失败，正在自动刷新以获取最新资源…");
        window.location.reload();
      }
    };

    const onError = (ev: ErrorEvent) => {
      // 资源加载失败（img/script）时 message 常为空，退化用 src 记账
      const target = ev.target as (HTMLScriptElement | HTMLLinkElement | HTMLImageElement) | null;
      const src = target && "src" in target ? String(target.src || "") : "";
      const text = ev.message || (src ? `资源加载失败: ${src}` : "未捕获的脚本异常");
      errorTracker.push({ message: text, source: "window:error" });
      // 部署换代后旧 HTML 引用失效 chunk 会同时表现为 script 加载失败
      if (src && isChunkFailure(text)) {
        tryRecoverFromChunkFailure(text);
      }
    };

    const onRejection = (ev: PromiseRejectionEvent) => {
      errorTracker.push({ message: ev.reason, source: "window:rejection" });
      const text =
        ev.reason instanceof Error ? `${ev.reason.name} ${ev.reason.message}` : String(ev.reason ?? "");
      if (isChunkFailure(text)) tryRecoverFromChunkFailure(text);
    };

    window.addEventListener("error", onError, true);
    window.addEventListener("unhandledrejection", onRejection);

    // 页面正常起来了 → 撤销本轮的重载标记，后续真出问题还能再自愈一次
    clearReloadMark(
      (() => {
        try {
          return window.sessionStorage;
        } catch {
          return null;
        }
      })(),
      window.location.pathname
    );

    return () => {
      window.removeEventListener("error", onError, true);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
