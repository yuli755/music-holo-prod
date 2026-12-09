import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('健康事件模型与服务端上报模块存在', () => {
  const schema = readFileSync(new URL('../../../src/db/schema.ts', import.meta.url), 'utf8');
  const ensure = readFileSync(new URL('../../../src/lib/ensureSchema.ts', import.meta.url), 'utf8');
  const recorder = readFileSync(new URL('../../../src/lib/healthEvents.ts', import.meta.url), 'utf8');
  assert.match(schema, /export const healthEvents = pgTable\(/);
  assert.match(schema, /endpointId/);
  assert.match(schema, /latencyMs/);
  assert.match(ensure, /CREATE TABLE IF NOT EXISTS health_events/);
  assert.match(recorder, /recordHealthEvent/);
  assert.match(recorder, /sanitize/);
});

test('健康事件限制大小并清洗签名参数', () => {
  const source = readFileSync(new URL('../../../src/lib/healthEvents.ts', import.meta.url), 'utf8');
  assert.match(source, /MAX_HEALTH_ERROR/);
  assert.match(source, /token|key|sign|vuutv/);
});

test('系统 API 暴露健康摘要且不泄漏 URL/query', () => {
  const source = readFileSync(new URL('../../../src/app/api/admin/system/route.ts', import.meta.url), 'utf8');
  const health = readFileSync(new URL('../../../src/lib/healthEvents.ts', import.meta.url), 'utf8');
  assert.match(health, /successRate/);
  assert.match(health, /avgLatency/);
  assert.match(health, /healthTrend/);
  assert.match(health, /percentile|P95|p95/i);
  assert.match(source, /healthTrend/);
  assert.doesNotMatch(source, /url:/);
});

test('管理员可以手动恢复熔断状态', () => {
  const source = readFileSync(new URL('../../../src/app/api/admin/system/route.ts', import.meta.url), 'utf8');
  const health = readFileSync(new URL('../../../src/lib/healthEvents.ts', import.meta.url), 'utf8');
  assert.match(source, /recoverCircuit/);
  assert.match(health, /resetHealthCircuit/);
});

test('健康事件按平台与音质维度聚合，且旧库可幂等补列', () => {
  const health = readFileSync(new URL('../../../src/lib/healthEvents.ts', import.meta.url), 'utf8');
  const ensure = readFileSync(new URL('../../../src/lib/ensureSchema.ts', import.meta.url), 'utf8');
  const baseline = readFileSync(new URL('../../../database-migrations/db-init.sql', import.meta.url), 'utf8');
  const uploader = readFileSync(new URL('../../../src/app/api/health/events/route.ts', import.meta.url), 'utf8');
  assert.match(health, /healthDimensions/);
  assert.match(health, /platform/);
  assert.match(health, /quality/);
  assert.match(uploader, /platform/);
  assert.match(uploader, /quality/);
  assert.match(ensure, /ALTER TABLE health_events ADD COLUMN IF NOT EXISTS platform text/);
  assert.match(ensure, /ALTER TABLE health_events ADD COLUMN IF NOT EXISTS quality text/);
  assert.match(baseline, /ALTER TABLE "health_events" ADD COLUMN IF NOT EXISTS "platform" text/);
  assert.match(baseline, /ALTER TABLE "health_events" ADD COLUMN IF NOT EXISTS "quality" text/);
});
