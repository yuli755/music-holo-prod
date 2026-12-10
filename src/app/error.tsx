"use client";

import { useEffect } from "react";
import { errorTracker } from "@/lib/errorTracker";

/**
 * 应用级错误边界（路由段兜底）
 * ------------------------------------------------------------------
 * 此前全应用没有任何 error boundary：任意客户端渲染错误都会掉到 Next
 * 内置的红色错误页，既难看又把内部堆栈暴露在用户面前（公网部署不该如此）。
 * 这一层保证：崩了也给一张与主题一致、可自助重试的页面，并明确告知
 * 「听歌的音频会话由原生后台维持，刷新不会中断正在放的音乐」。
 *
 * 说明：这是整站的**最后兜底**，日常错误仍由各组件内部的 try/catch、
 * Holo3DVisualizer 的 fallback、播放器的容灾逻辑就地处理，不会走到这里。
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // 只在控制台留全量堆栈供排障；页面正文不展示，避免泄露内部信息
    console.error("[AppError]", error);
    // 同步进 L1 全站账本（window.__ERROR_TRACKER__.snapshot() 可见）
    errorTracker.push({ message: error?.message ?? "route error", source: "boundary:route" });
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 bg-[var(--holo-surface-hover)] px-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--holo-red)]/10 text-3xl">🎵</div>
      <div className="space-y-1.5">
        <h1 className="text-lg font-bold text-[var(--holo-text-strong)]">界面出了点小状况</h1>
        <p className="max-w-sm text-xs leading-relaxed text-[var(--holo-text-subtle)]">
          页面渲染遇到意外错误。正在播放的音乐由系统后台维持，通常不会因此中断；
          点击下方按钮重试，或刷新页面即可恢复。
        </p>
      </div>
      <button
        onClick={reset}
        className="rounded-full bg-[var(--holo-fill)] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 active:scale-95"
      >
        重试
      </button>
      {error.digest ? (
        <p className="text-[10px] text-[var(--holo-text-subtle)]">排障码：{error.digest}</p>
      ) : null}
    </main>
  );
}
