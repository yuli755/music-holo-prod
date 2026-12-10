import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";
register(new URL("./aliasHooks.mjs", import.meta.url));

const {
  AUDIT_RETENTION_DAYS,
  AUDIT_MAX_DETAIL_BYTES,
  sanitizeAuditDetail,
  auditCutoffFor,
  auditRiskOf,
  compactAuditDetail,
} = await import("../../../src/lib/auditLifecycle.ts");

test("审计动作按风险分级", () => {
  assert.equal(auditRiskOf("user.delete"), "high");
  assert.equal(auditRiskOf("user.set_password"), "high");
  assert.equal(auditRiskOf("user.disable"), "high");
  assert.equal(auditRiskOf("user.force_logout"), "medium");
  assert.equal(auditRiskOf("system.registration"), "medium");
  assert.equal(auditRiskOf("user.enable"), "low");
});

test("高风险审计保留更久", () => {
  assert.equal(AUDIT_RETENTION_DAYS.high, 365);
  assert.equal(AUDIT_RETENTION_DAYS.medium, 180);
  assert.equal(AUDIT_RETENTION_DAYS.low, 90);
  const now = new Date("2026-12-09T00:00:00Z");
  assert.equal(auditCutoffFor("user.delete", now).toISOString(), "2025-12-09T00:00:00.000Z");
  assert.equal(auditCutoffFor("user.enable", now).toISOString(), "2026-09-10T00:00:00.000Z");
});

test("审计详情移除密码、token、hash、cookie 等敏感字段", () => {
  const value = sanitizeAuditDetail({
    reason: "测试",
    password: "secret",
    token: "abc",
    nested: { passwordHash: "hash", safe: true },
  });
  assert.deepEqual(value, { reason: "测试", nested: { safe: true } });
});

test("审计详情限制在 4KB 内并保留可读摘要", () => {
  assert.equal(AUDIT_MAX_DETAIL_BYTES, 4096);
  const compact = compactAuditDetail({ text: "x".repeat(10000), safe: "ok" });
  assert.ok(Buffer.byteLength(JSON.stringify(compact), "utf8") <= AUDIT_MAX_DETAIL_BYTES);
  assert.equal(compact.safe, "ok");
});
