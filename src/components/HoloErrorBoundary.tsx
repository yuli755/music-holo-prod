"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { errorTracker } from "@/lib/errorTracker";
import { classifyTransportError, ERROR_CLASS_ADVICE, ERROR_CLASS_HINT } from "@/lib/errorClassify";

interface BoundaryProps {
  children: ReactNode;
  /** 账本来源标记（boundary:xxx），也是降级卡片上的区域名 */
  label: string;
  /** 可选：出错时渲染的自定义降级 UI（默认给主题一致的降级卡片） */
  fallback?: ReactNode;
  /** 装饰性区域（崩了无碍功能）设 true：降级时直接不渲染，连卡片都不占位 */
  decorative?: boolean;
}

interface BoundaryState {
  error: Error | null;
}

/**
 * 区域级错误边界 —— 错误隔离第 2 层（组件粒度）
 * ------------------------------------------------------------------
 * 单页应用的视图都挂在一个 page.tsx 下，任何一个"增强型"区域
 * （three.js 可视化、评论区…）渲染崩溃都会连坐整页。路由级 error.tsx
 * 兜得住，但代价是整页重装 —— 播放、搜索状态全丢。
 * 这里把高风险区域各自圈进独立边界：**谁的区域谁降级，音乐继续放，
 * 其它交互照常**。崩溃同时记入 errorTracker 账本（L1），供 __ERROR_TRACKER__ 消费。
 */
export default class HoloErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    errorTracker.push({
      message: `${error.message}${info.componentStack ? ` @${info.componentStack.split("\n")[1]?.trim() ?? ""}` : ""}`,
      source: `boundary:${this.props.label}`,
    });
  }

  private reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.decorative) return null;
    if (this.props.fallback !== undefined) return this.props.fallback;

    const kind = classifyTransportError(error);
    return (
      <div className="flex min-h-[120px] flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--holo-border)] bg-[var(--holo-surface)]/70 p-5 text-center">
        <div className="text-2xl" aria-hidden>
          {kind === "network" ? "📡" : kind === "timeout" ? "⏳" : "🧩"}
        </div>
        <p className="text-xs font-semibold text-[var(--holo-text-strong)]">{`${this.props.label}暂时不可用`}</p>
        <p className="max-w-xs text-[11px] leading-relaxed text-[var(--holo-text-subtle)]">{ERROR_CLASS_HINT[kind]}</p>
        <ul className="max-w-xs space-y-0.5 text-[10px] leading-relaxed text-[var(--holo-text-subtle)]">
          {ERROR_CLASS_ADVICE[kind].map((s) => (
            <li key={s}>· {s}</li>
          ))}
        </ul>
        <button
          onClick={this.reset}
          className="rounded-full border border-[var(--holo-border)] bg-[var(--holo-surface)] px-4 py-1.5 text-[11px] font-semibold text-[var(--holo-text-strong)] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)] active:scale-95"
        >
          重试该区域
        </button>
      </div>
    );
  }
}
