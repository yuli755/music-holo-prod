import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(new URL("./aliasHooks.mjs", import.meta.url));
// Never connect to a real database: only replace the pg transport, keeping
// Drizzle's actual timestamp decoders in the test path.
process.env.DATABASE_URL ||= "postgresql://test:test@127.0.0.1:1/test";
process.env.TZ = "Asia/Shanghai";
const { pool } = await import("../../../src/db/index.ts");
const { auditLogStats } = await import("../../../src/lib/adminUsers.ts");
const { healthSummary, healthTrend } = await import("../../../src/lib/healthEvents.ts");

function databaseRows(t, rows) {
  t.mock.method(pool, "query", async (config) => ({
    rows: config.rowMode === "array" ? rows.map((row) => Object.values(row)) : rows,
    rowCount: rows.length,
  }));
}

test("审计统计解码 PostgreSQL 字符串时间，统一返回 UTC ISO", async (t) => {
  databaseRows(t, [{
    total: 45,
    oldest: "2026-12-09 02:59:13.031523",
    newest: "2026-12-09 05:50:15.164384",
    high_risk: 12,
  }]);
  assert.deepEqual(await auditLogStats(), {
    total: 45,
    highRisk: 12,
    oldest: "2026-12-09T02:59:13.031Z",
    newest: "2026-12-09T05:50:15.164Z",
  });
});

test("空审计表返回零计数和 null 时间", async (t) => {
  databaseRows(t, [{ total: 0, oldest: null, newest: null, high_risk: 0 }]);
  assert.deepEqual(await auditLogStats(), { total: 0, highRisk: 0, oldest: null, newest: null });
});

test("健康摘要解码聚合时间并保留成功率、延迟与错误", async (t) => {
  databaseRows(t, [
    { endpoint_id: "source:1", scope: "resolve", total: 3, ok: 2, avg_latency: 125, last_seen: "2026-12-09 08:40:37.683698", last_error: "请求超时" },
    { endpoint_id: "source:2", scope: "playback", total: 1, ok: 1, avg_latency: 0, last_seen: "2026-12-09 08:41:00", last_error: null },
  ]);
  assert.deepEqual(await healthSummary(), [
    { endpointId: "source:1", scope: "resolve", total: 3, successRate: 67, avgLatency: 125, lastSeen: "2026-12-09T08:40:37.683Z", lastError: "请求超时" },
    { endpointId: "source:2", scope: "playback", total: 1, successRate: 100, avgLatency: 0, lastSeen: "2026-12-09T08:41:00.000Z", lastError: null },
  ]);
});

test("没有健康事件时摘要返回空列表", async (t) => {
  databaseRows(t, []);
  assert.deepEqual(await healthSummary(), []);
});

test("健康趋势把 PostgreSQL 字符串聚合转换为日期键，不调用 Date 方法", async (t) => {
  databaseRows(t, [
    { day: "2026-12-08", total: 5, ok: 4, avg_latency: 90, p50: 70, p95: 210 },
    { day: "2026-12-09", total: 3, ok: 1, avg_latency: 140, p50: 120, p95: 260 },
  ]);
  assert.deepEqual(await healthTrend(7), [
    { day: "2026-12-08", total: 5, successRate: 80, avgLatency: 90, p50: 70, p95: 210 },
    { day: "2026-12-09", total: 3, successRate: 33, avgLatency: 140, p50: 120, p95: 260 },
  ]);
});

test("空趋势返回空数组", async (t) => {
  databaseRows(t, []);
  assert.deepEqual(await healthTrend(30), []);
});
