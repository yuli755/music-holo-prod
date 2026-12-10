import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const schema = readFileSync(new URL("../../../src/db/schema.ts", import.meta.url), "utf8");
const ensure = readFileSync(new URL("../../../src/lib/ensureSchema.ts", import.meta.url), "utf8");
const baseline = readFileSync(new URL("../../../database-migrations/db-init.sql", import.meta.url), "utf8");

test("Drizzle schema 声明用户状态与审计表", () => {
  assert.match(schema, /status:\s*text\("status"\)/);
  assert.match(schema, /disabledReason:\s*text\("disabled_reason"\)/);
  assert.match(schema, /disabledUntil:\s*timestamp\("disabled_until"\)/);
  assert.match(schema, /lastLoginAt:\s*timestamp\("last_login_at"\)/);
  assert.match(schema, /updatedAt:\s*timestamp\("updated_at"\)/);
  assert.match(schema, /export const adminAuditLogs = pgTable\(\s*"admin_audit_logs"/);
  assert.match(schema, /adminUserId:\s*integer\("admin_user_id"\)/);
  assert.match(schema, /targetUserId:\s*integer\("target_user_id"\)/);
  assert.match(schema, /detail:\s*jsonb\("detail"\)/);
});

test("运行时自愈 DDL 与基线 SQL 都包含相同字段和审计表", () => {
  for (const sql of [ensure, baseline]) {
    assert.match(sql, /"?status"?\s+text DEFAULT 'active' NOT NULL/);
    assert.match(sql, /"?disabled_reason"?\s+text/);
    assert.match(sql, /"?disabled_until"?\s+timestamp/);
    assert.match(sql, /"?last_login_at"?\s+timestamp/);
    assert.match(sql, /"?updated_at"?\s+timestamp DEFAULT now\(\) NOT NULL/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "?admin_audit_logs"?/);
    assert.match(sql, /"?admin_user_id"?\s+integer/);
    assert.match(sql, /"?action"?\s+text NOT NULL/);
    assert.match(sql, /"?target_user_id"?\s+integer/);
    assert.match(sql, /"?detail"?\s+jsonb/);
  }
  assert.match(ensure, /admin_audit_logs_created_idx/);
  assert.match(baseline, /admin_audit_logs_created_idx/);
});

test("会话用户能反映账号状态，供登录与控制台判定", () => {
  const session = readFileSync(new URL("../../../src/lib/session.ts", import.meta.url), "utf8");
  assert.match(session, /isDisabled|status/);
  assert.match(session, /row\.status/);
});
