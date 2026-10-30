"use client";

/**
 * 根布局级错误边界 —— 错误隔离第 2 层的最后一格
 * ------------------------------------------------------------------
 * Next.js 约定：`error.tsx` 兜住的是 root layout **内部**的渲染错误；
 * 若 root layout 自己崩了（字体/全局 Provider/layout 里挂的组件），
 * 只有 `global-error.tsx` 能接住，否则会掉到浏览器级白屏。
 * 这个文件必须自带 <html>/<body>（此时没有任何 layout 存在），
 * 并且刻意**零内部依赖** —— layout 崩了意味着外层上下文已不可信，
 * 兜底页只允许用内联样式活下来，绝不再 import 任何共享组件。
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="zh-CN">
      <body style={{ margin: 0, background: "#f5f5f5" }}>
        <main
          style={{
            minHeight: "100vh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 18,
            padding: "0 24px",
            textAlign: "center",
            fontFamily: "system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif",
          }}
        >
          <div style={{ width: 64, height: 64, borderRadius: "50%", background: "rgba(215,36,54,.1)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28 }}>
            🎵
          </div>
          <div>
            <h1 style={{ margin: "0 0 6px", fontSize: 17, fontWeight: 700, color: "#333" }}>应用外壳遇到意外错误</h1>
            <p style={{ margin: 0, maxWidth: 340, fontSize: 12, lineHeight: 1.7, color: "#8a8f9f" }}>
              界面初始化失败。正在播放的音乐由系统后台维持，通常不会因此中断；刷新页面即可恢复。
            </p>
          </div>
          <button
            onClick={reset}
            style={{ border: "none", borderRadius: 999, background: "#d72436", color: "#fff", padding: "10px 26px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
          >
            刷新重试
          </button>
          {error?.digest ? <p style={{ margin: 0, fontSize: 10, color: "#b9bdc9" }}>排障码：{error.digest}</p> : null}
        </main>
      </body>
    </html>
  );
}
