import { db } from "@/db";
import { healthEvents } from "@/db/schema";
import { count, desc, gte, max, sql } from "drizzle-orm";

export const MAX_HEALTH_ERROR = 240;
export const HEALTH_SCOPES = ["channel", "resolve", "playback", "circuit", "cooldown", "half-open"] as const;

const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 60_000;
const circuitState = new Map<string, { failures: number; cooldownUntil: number }>();

export function isHealthCircuitOpen(endpointId: string, now = Date.now()): boolean {
  const state = circuitState.get(endpointId);
  if (!state) return false;
  if (state.cooldownUntil <= now) { state.cooldownUntil = 0; state.failures = 0; return false; }
  return state.failures >= CIRCUIT_FAILURE_THRESHOLD;
}

function updateCircuit(endpointId: string, ok: boolean) {
  const state = circuitState.get(endpointId) || { failures: 0, cooldownUntil: 0 };
  if (ok) { state.failures = 0; state.cooldownUntil = 0; }
  else { state.failures += 1; if (state.failures >= CIRCUIT_FAILURE_THRESHOLD) state.cooldownUntil = Date.now() + CIRCUIT_COOLDOWN_MS; }
  circuitState.set(endpointId, state);
}
const sanitize = (value: unknown) => String(value ?? "").replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, "$1").replace(/\b(token|key|sign|vuutv|auth)=[^\s&]*/gi, "$1=***").slice(0, MAX_HEALTH_ERROR);

export async function recordHealthEvent(input: { endpointId: string; scope: string; ok: boolean; latencyMs?: number; status?: number; error?: string; platform?: string; quality?: string }): Promise<void> {
  updateCircuit(input.endpointId, input.ok);
  try {
    await db.insert(healthEvents).values({
      endpointId: input.endpointId.slice(0, 160),
      scope: input.scope.slice(0, 40),
      platform: input.platform ? input.platform.slice(0, 24) : null,
      quality: input.quality ? input.quality.slice(0, 16) : null,
      ok: input.ok,
      latencyMs: Math.max(0, Math.round(input.latencyMs || 0)),
      status: input.status || null,
      error: input.error ? sanitize(input.error) : null,
    });
  } catch { /* 健康记录是旁路，不能拖垮播放 */ }
}

/** 按平台 / 音质 / scope 三个维度聚合，回答「哪个平台哪种音质在挂」。 */
export async function healthDimensions(since = new Date(Date.now() - 24 * 60 * 60 * 1000)) {
  const result = await db.execute(sql`
    SELECT coalesce(platform, 'unknown') AS platform, coalesce(quality, '-') AS quality, scope,
      count(*)::int AS total,
      count(*) FILTER (WHERE ok)::int AS ok,
      round(avg(latency_ms))::int AS avg_latency,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95
    FROM health_events
    WHERE created_at >= ${since}
    GROUP BY 1, 2, 3
    ORDER BY total DESC
  `);
  const rows = (result as unknown as { rows?: Array<{ platform: string; quality: string; scope: string; total: number; ok: number; avg_latency: number; p95: number }> }).rows ?? [];
  return rows.map((row) => ({
    platform: row.platform,
    quality: row.quality,
    scope: row.scope,
    total: row.total,
    successRate: row.total ? Math.round((row.ok / row.total) * 100) : 0,
    avgLatency: Math.round(row.avg_latency || 0),
    p95: Math.round(row.p95 || 0),
  }));
}

export function resetHealthCircuit(endpointId: string): boolean {
  return circuitState.delete(endpointId);
}

export function circuitSummary() {
  const now = Date.now();
  return [...circuitState.entries()].map(([endpointId, state]) => ({ endpointId, status: state.cooldownUntil > now ? "open" : "closed", failures: state.failures, cooldownUntil: state.cooldownUntil || null }));
}

/** PostgreSQL text day key (YYYY-MM-DD) — never a JS Date, since pg returns timestamps as strings. */
type TrendRow = { day: string; total: number; ok: number; avg_latency: number | string; p50: number | string; p95: number | string };

export async function healthTrend(days = 7) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const result = await db.execute(sql`
    SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*)::int AS total,
      count(*) FILTER (WHERE ok)::int AS ok,
      round(avg(latency_ms))::int AS avg_latency,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) AS p50,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95
    FROM health_events WHERE created_at >= ${since}
    GROUP BY 1 ORDER BY 1
  `);
  const rows = (result as unknown as { rows?: TrendRow[] }).rows ?? [];
  return rows.map((row) => ({
    day: String(row.day ?? ""),
    total: row.total,
    successRate: row.total ? Math.round((row.ok / row.total) * 100) : 0,
    avgLatency: Math.round(Number(row.avg_latency) || 0),
    p50: Math.round(Number(row.p50) || 0),
    p95: Math.round(Number(row.p95) || 0),
  }));
}

export async function healthSummary(since = new Date(Date.now() - 24 * 60 * 60 * 1000)) {
  // health events include resolve attempts, playback MediaError and channel probes;
  // the scope is intentionally exposed so the console can distinguish user-visible failures.
  const rows = await db
    .select({
      endpointId: healthEvents.endpointId,
      scope: healthEvents.scope,
      total: count(),
      ok: sql<number>`count(*) FILTER (WHERE ${healthEvents.ok})`.mapWith(Number),
      avgLatency: sql<number>`round(avg(${healthEvents.latencyMs}))`.mapWith(Number),
      // max(column) applies the same UTC decoder as ordinary timestamp reads.
      lastSeen: max(healthEvents.createdAt),
      lastError: sql<string | null>`max(${healthEvents.error}) FILTER (WHERE NOT ${healthEvents.ok})`,
    })
    .from(healthEvents)
    .where(gte(healthEvents.createdAt, since))
    .groupBy(healthEvents.endpointId, healthEvents.scope)
    .orderBy(desc(count()));
  return rows.map((row) => ({
    endpointId: row.endpointId,
    scope: row.scope,
    total: row.total,
    successRate: row.total ? Math.round((row.ok / row.total) * 100) : 0,
    avgLatency: row.avgLatency || 0,
    lastSeen: row.lastSeen?.toISOString() ?? null,
    lastError: row.lastError || null,
  }));
}
