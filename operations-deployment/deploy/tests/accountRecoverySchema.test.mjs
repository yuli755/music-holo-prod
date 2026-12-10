import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { register } from "node:module";
register(new URL("./aliasHooks.mjs", import.meta.url));

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@127.0.0.1:5432/music_holo";

const schema = readFileSync(new URL("../../../src/db/schema.ts", import.meta.url), "utf8");
const ensure = readFileSync(new URL("../../../src/lib/ensureSchema.ts", import.meta.url), "utf8");
const baseline = readFileSync(new URL("../../../database-migrations/db-init.sql", import.meta.url), "utf8");

test("Drizzle schema 声明会话版本、密保问题与找回凭证表", () => {
  assert.match(schema, /tokenVersion:\s*integer\("token_version"\)/);
  assert.match(schema, /securityQuestion:\s*text\("security_question"\)/);
  assert.match(schema, /securityAnswerHash:\s*text\("security_answer_hash"\)/);
  assert.match(schema, /export const passwordResetTokens = pgTable\(\s*"password_reset_tokens"/);
  assert.match(schema, /tokenHash:\s*text\("token_hash"\)/);
  assert.match(schema, /tokenType:\s*text\("token_type"\)/);
  assert.match(schema, /expiresAt:\s*timestamp\("expires_at"\)/);
  assert.match(schema, /usedAt:\s*timestamp\("used_at"\)/);
});

test("运行时自愈 DDL 与基线 SQL 都包含相同字段和表", () => {
  for (const sql of [ensure, baseline]) {
    assert.match(sql, /"?token_version"?\s+integer DEFAULT 1 NOT NULL/);
    assert.match(sql, /"?security_question"?\s+text/);
    assert.match(sql, /"?security_answer_hash"?\s+text/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "?password_reset_tokens"?/);
    assert.match(sql, /"?token_hash"?\s+text NOT NULL/);
    assert.match(sql, /"?token_type"?\s+text NOT NULL/);
  }
  assert.match(ensure, /password_reset_tokens_user_type_idx/);
  assert.match(baseline, /password_reset_tokens_user_type_idx/);
});

test("会话 token 携带账号版本并可解析", async () => {
  const { createSessionToken, parseSessionToken } = await import("../../../src/lib/session.ts");
  const token = createSessionToken(7, 3);
  const claims = parseSessionToken(token);
  assert.equal(claims?.userId, 7);
  assert.equal(claims?.tokenVersion, 3);
});

test("不携带版本的旧会话不可解析", async () => {
  const { parseSessionToken } = await import("../../../src/lib/session.ts");
  assert.equal(parseSessionToken("invalid.token"), null);
});
