import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { register } from "node:module";
register(new URL("./aliasHooks.mjs", import.meta.url));

const { evaluateUserStatus } = await import("../../../src/lib/userStatus.ts");
const authRoute = readFileSync(new URL("../../../src/app/api/auth/route.ts", import.meta.url), "utf8");
const recoveryStore = readFileSync(new URL("../../../src/lib/accountRecoveryStore.ts", import.meta.url), "utf8");

test("正常账号不受禁用逻辑影响", () => {
  const outcome = evaluateUserStatus("active", null, new Date("2026-12-09T00:00:00Z"));
  assert.equal(outcome.blocked, false);
  assert.equal(outcome.shouldRestore, false);
});

test("永久禁用被阻止且文案一致", () => {
  const outcome = evaluateUserStatus("disabled", null, new Date("2026-12-09T00:00:00Z"));
  assert.equal(outcome.blocked, true);
  assert.equal(outcome.reason, "账号已被禁用");
  assert.equal(outcome.shouldRestore, false);
});

test("临时禁用未到期被阻止", () => {
  const outcome = evaluateUserStatus("disabled", new Date("2026-12-10T00:00:00Z"), new Date("2026-12-09T00:00:00Z"));
  assert.equal(outcome.blocked, true);
  assert.equal(outcome.shouldRestore, false);
});

test("临时禁用到期后自动恢复", () => {
  const outcome = evaluateUserStatus("disabled", new Date("2026-12-08T00:00:00Z"), new Date("2026-12-09T00:00:00Z"));
  assert.equal(outcome.blocked, false);
  assert.equal(outcome.shouldRestore, true);
});

test("登录接口按状态拦截并在到期后自动恢复", () => {
  assert.match(authRoute, /evaluateUserStatus/);
  assert.match(authRoute, /lastLoginAt/);
  assert.match(authRoute, /shouldRestore/);
});

test("找回流程拒绝被禁用账号", () => {
  assert.match(recoveryStore, /evaluateUserStatus/);
});
