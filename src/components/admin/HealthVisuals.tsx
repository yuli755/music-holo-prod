"use client";

import { useState } from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";

/**
 * 系统面板 · 健康数据可视化
 * ------------------------------------------------------------------
 * 目标：把健康数据从「可读」提升到「一眼可见异常」。
 * 纯文本列表要求读者逐行心算对比（0% 与 100% 并排时要在两行文字间做减法），
 * 而「哪个平台在挂」「趋势在变好还是变坏」这类判断，图表能在一眼内给出。
 *
 * 三个实现约束：
 *   1) **零图表库**：项目不引入 recharts/chart.js，用 flex + 百分比高度手绘，
 *      与既有 HoloLogo 的轻量自绘风格一致，也避免包体回归；
 *   2) **颜色全走语义 token**：--holo-ok / --holo-warn / --holo-bad 在明暗两主题
 *      均达 WCAG AA（见 globals.css 与 healthSemantics.test.mjs 的实测守护）；
 *   3) **纯展示**：无副作用、无取数，props 进 props 出，便于单独测试与复用。
 */

export interface HealthDimension {
  platform: string;
  quality: string;
  scope: string;
  total: number;
  successRate: number;
  avgLatency: number;
  p95: number;
}

export interface HealthTrendPoint {
  day: string;
  total: number;
  successRate: number;
  avgLatency: number;
  p50: number;
  p95: number;
}

export interface CircuitState {
  endpointId: string;
  status: string;
  failures: number;
  cooldownUntil: number | null;
}

export interface EndpointHealth {
  endpointId: string;
  scope: string;
  total: number;
  successRate: number;
  avgLatency: number;
  lastSeen: string | null;
  lastError: string | null;
}

/** 语义三档：成功 / 警告 / 错误。阈值集中在这一处，避免各组件各写一套。 */
export type HealthTone = "ok" | "warn" | "bad";

const TONE_TOKEN: Record<HealthTone, string> = {
  ok: "var(--holo-ok)",
  warn: "var(--holo-warn)",
  bad: "var(--holo-bad)",
};

const TONE_SOFT_TOKEN: Record<HealthTone, string> = {
  ok: "var(--holo-ok-soft)",
  warn: "var(--holo-warn-soft)",
  bad: "var(--holo-bad-soft)",
};

/** 成功率 → 语义档位。≥90 良好，≥70 降级但可用，<70 视为故障。 */
export function toneOf(successRate: number): HealthTone {
  if (successRate >= 90) return "ok";
  if (successRate >= 70) return "warn";
  return "bad";
}

/** 百分比文本：避免 33.333333% 这类噪声 */
function pct(value: number): string {
  return `${Math.round(value)}%`;
}

/* ============================== 平台 / 音质分布 ============================== */

export function HealthDistributionBars({ items }: { items?: HealthDimension[] }) {
  return (
    <div data-testid="health-distribution" className="space-y-2">
      {!items?.length ? (
        <p className="text-xs text-[var(--holo-text-subtle)]">暂无维度数据</p>
      ) : (
        items.map((item) => {
          const tone = toneOf(item.successRate);
          const failed = Math.max(0, 100 - item.successRate);
          return (
            <div
              key={`${item.platform}:${item.quality}:${item.scope}`}
              className="flex items-center gap-3"
              title={`${item.platform} · ${item.quality} · ${item.scope} — 成功率 ${pct(item.successRate)}（${item.total} 次）· P95 ${item.p95}ms`}
            >
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--holo-text-muted)]">
                {item.platform} · {item.quality} · {item.scope}
              </span>
              <span
                className="w-11 shrink-0 text-right text-[11px] font-bold"
                style={{ color: TONE_TOKEN[tone] }}
              >
                {pct(item.successRate)}
              </span>
              <span className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-[var(--holo-surface-sunken)]">
                <span className="flex h-full">
                  <span
                    className="h-full"
                    style={{ width: `${item.successRate}%`, background: TONE_TOKEN[tone] }}
                  />
                  {failed > 0 && (
                    <span
                      className="h-full"
                      style={{ width: `${failed}%`, background: "var(--holo-bad)" }}
                    />
                  )}
                </span>
              </span>
            </div>
          );
        })
      )}
    </div>
  );
}

/* ================================ 健康趋势 ================================ */

export function HealthTrendChart({
  trend7d,
  trend30d,
}: {
  trend7d?: HealthTrendPoint[];
  trend30d?: HealthTrendPoint[];
}) {
  const [window, setWindow] = useState<7 | 30>(7);
  const points = window === 7 ? trend7d : trend30d;
  const max = Math.max(1, points?.length ?? 1);

  return (
    <div data-testid="health-trend" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-[var(--holo-text-subtle)]">
          柱高 = 当日成功率
        </span>
        <span className="flex rounded-lg border border-[var(--holo-border)] p-0.5 text-[10px]">
          {([7, 30] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWindow(w)}
              aria-pressed={window === w}
              className={`rounded-md px-2 py-0.5 font-semibold transition ${
                window === w
                  ? "bg-[var(--holo-surface-active)] text-[var(--holo-text-strong)]"
                  : "text-[var(--holo-text-muted)]"
              }`}
            >
              {w} 天
            </button>
          ))}
        </span>
      </div>

      {!points?.length ? (
        <p className="text-xs text-[var(--holo-text-subtle)]">暂无趋势数据</p>
      ) : (
        <>
          <div className="flex h-20 items-end gap-1">
            {points.map((point) => {
              const tone = toneOf(point.successRate);
              return (
                <span
                  key={point.day}
                  className="flex-1 rounded-t"
                  style={{
                    height: `${Math.max(4, point.successRate)}%`,
                    background: TONE_TOKEN[tone],
                    opacity: point.total ? 1 : 0.25,
                  }}
                  title={`${point.day} — 成功率 ${pct(point.successRate)}（${point.total} 次）· P50 ${point.p50}ms · P95 ${point.p95}ms`}
                />
              );
            })}
          </div>
          <div className="flex justify-between text-[9px] text-[var(--holo-text-subtle)]">
            <span>{points[0]?.day}</span>
            <span>{points[points.length - 1]?.day}</span>
          </div>
          <p className="text-[10px] text-[var(--holo-text-muted)]">
            共 {points.length} 天 / 上限 {max} 天 · 悬停柱子看 P50 / P95
          </p>
        </>
      )}
    </div>
  );
}

/* ================================ 熔断状态 ================================ */

export function CircuitBadges({ items }: { items?: CircuitState[] }) {
  return (
    <div data-testid="health-circuits" className="flex flex-wrap gap-2">
      {!items?.length ? (
        <p className="text-xs text-[var(--holo-text-subtle)]">暂无活动熔断</p>
      ) : (
        items.map((item) => {
          const open = item.status === "open";
          const tone: HealthTone = open ? "bad" : "ok";
          const Icon = open ? ShieldAlert : ShieldCheck;
          return (
            <span
              key={item.endpointId}
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
              style={{
                color: TONE_TOKEN[tone],
                background: TONE_SOFT_TOKEN[tone],
                borderColor: TONE_TOKEN[tone],
              }}
              title={`${item.endpointId} — ${item.status} · failures ${item.failures}`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="font-mono">{item.endpointId}</span>
              <span>{item.status}</span>
              <span className="opacity-70">×{item.failures}</span>
            </span>
          );
        })
      )}
    </div>
  );
}

/* ============================== 音源 / 端点健康 ============================== */

export function EndpointHealthRows({ items }: { items?: EndpointHealth[] }) {
  return (
    <div data-testid="health-endpoints" className="space-y-1.5">
      {!items?.length ? (
        <p className="text-xs text-[var(--holo-text-subtle)]">
          暂无服务端健康事件；新播放/目录请求会逐步累积数据。
        </p>
      ) : (
        items.map((item) => {
          const tone = toneOf(item.successRate);
          return (
            <div
              key={`${item.scope}:${item.endpointId}`}
              className="flex items-center gap-3 rounded-lg bg-[var(--holo-surface-sunken)] p-2 text-[11px]"
              title={
                item.lastError
                  ? `${item.scope} · ${item.endpointId} — 最近错误：${item.lastError}`
                  : `${item.scope} · ${item.endpointId}`
              }
            >
              <span className="min-w-0 flex-1 truncate font-mono text-[var(--holo-text-muted)]">
                {item.scope} · {item.endpointId}
              </span>
              <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-[var(--holo-border)]">
                <span
                  className="block h-full rounded-full"
                  style={{ width: `${Math.max(2, item.successRate)}%`, background: TONE_TOKEN[tone] }}
                />
              </span>
              <span
                className="w-11 shrink-0 text-right font-bold"
                style={{ color: TONE_TOKEN[tone] }}
              >
                {pct(item.successRate)}
              </span>
              <span className="w-16 shrink-0 text-right text-[var(--holo-text-muted)]">
                {item.avgLatency}ms
              </span>
              {item.lastError && (
                <span className="max-w-[10rem] shrink-0 truncate text-[10px] text-[var(--holo-bad)]">
                  {item.lastError}
                </span>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
