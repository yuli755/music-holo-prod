import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const storePath = new URL("../../../src/lib/accountRecoveryStore.ts", import.meta.url);
test("找回存储层存在并使用统一凭证表", () => {
  assert.equal(existsSync(storePath), true, "缺少 accountRecoveryStore.ts");
  const source = readFileSync(storePath, "utf8");
  assert.match(source, /passwordResetTokens/);
  assert.match(source, /users/);
  assert.match(source, /"recovery_code"/);
  assert.match(source, /"admin_link"/);
});

test("恢复码与管理员 token 只以摘要入库", () => {
  const source = readFileSync(storePath, "utf8");
  assert.match(source, /hashRecoverySecret/);
  assert.doesNotMatch(source, /tokenHash:\s*code\b/);
  assert.doesNotMatch(source, /tokenHash:\s*token\b/);
});

test("密码重置会递增会话版本并核销用户全部未用凭证", () => {
  const source = readFileSync(storePath, "utf8");
  assert.match(source, /tokenVersion:\s*sql`\$\{users\.tokenVersion\} \+ 1`/);
  assert.match(source, /usedAt:\s*now/);
  assert.match(source, /isNull\(passwordResetTokens\.usedAt\)/);
});

test("管理员链接具备 15 分钟过期时间", () => {
  const source = readFileSync(storePath, "utf8");
  assert.match(source, /15\s*\*\s*60\s*\*\s*1000|ADMIN_RESET_TTL_MS/);
  assert.match(source, /expiresAt/);
});

test("密保答案只存 scrypt 哈希并用 verifyPassword 校验", () => {
  const source = readFileSync(storePath, "utf8");
  assert.match(source, /securityAnswerHash/);
  assert.match(source, /verifyPassword/);
  assert.doesNotMatch(source, /securityAnswerHash:\s*answer\b/);
});
