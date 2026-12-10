import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const cliPath = new URL("../../../scripts/reset-admin.mjs", import.meta.url);
test("管理员重置 CLI 文件存在", () => {
  assert.equal(existsSync(cliPath), true, "缺少 scripts/reset-admin.mjs");
});

test("CLI 校验密码长度并提供可测试的重置函数", async () => {
  const cli = await import(cliPath);
  assert.equal(cli.validateNewPassword("short12"), "新密码至少需要 8 位");
  assert.equal(cli.validateNewPassword("safe-password-123"), null);
  assert.equal(typeof cli.resetAdminPassword, "function");
});

test("CLI 只允许管理员账号并递增会话版本、核销找回凭证", async () => {
  const cli = await import(cliPath);
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql: String(sql), params });
      if (String(sql).toLowerCase().includes("from users")) return { rows: [{ id: 3, username: "admin" }] };
      return { rows: [] };
    },
  };
  const result = await cli.resetAdminPassword(client, "admin", "safe-password-123");
  assert.equal(result.username, "admin");
  assert.ok(calls.some((call) => /is_admin\s*=\s*true/i.test(call.sql)));
  assert.ok(calls.some((call) => /token_version\s*=\s*token_version\s*\+\s*1/i.test(call.sql)));
  assert.ok(calls.some((call) => /password_reset_tokens/.test(call.sql) && /used_at\s*=\s*now\(\)/i.test(call.sql)));
});

test("CLI 拒绝非管理员目标", async () => {
  const cli = await import(cliPath);
  const client = { async query() { return { rows: [] }; } };
  await assert.rejects(() => cli.resetAdminPassword(client, "normal", "safe-password-123"), /管理员账号不存在/);
});

test("CLI 不把明文密码写入日志或源码输出", () => {
  const source = readFileSync(cliPath, "utf8");
  assert.doesNotMatch(source, /console\.(?:log|error)\([^)]*password\b/);
  assert.doesNotMatch(source, /console\.(?:log|error)\([^)]*newPassword\b/);
});
