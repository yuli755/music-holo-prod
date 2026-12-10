import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const recoveryPath = new URL("../../../src/app/api/auth/recovery/route.ts", import.meta.url);
const adminPath = new URL("../../../src/app/api/auth/admin/route.ts", import.meta.url);
const authPath = new URL("../../../src/app/api/auth/route.ts", import.meta.url);

test("找回 API 与管理员 API 路由存在", () => {
  assert.equal(existsSync(recoveryPath), true, "缺少 /api/auth/recovery");
  assert.equal(existsSync(adminPath), true, "缺少 /api/auth/admin");
});

test("找回 API 覆盖三种重置方式与两项账号安全设置", () => {
  const source = readFileSync(recoveryPath, "utf8");
  for (const action of [
    "regenerateRecoveryCodes",
    "setSecurityQuestion",
    "clearSecurityQuestion",
    "resetByRecoveryCode",
    "resetBySecurityAnswer",
    "resetByToken",
  ]) {
    assert.match(source, new RegExp(action), `缺少 action=${action}`);
  }
});

test("公开找回失败使用统一文案并限流", () => {
  const source = readFileSync(recoveryPath, "utf8");
  assert.match(source, /找回信息无效或已过期/);
  assert.match(source, /rateLimit\(/);
  assert.match(source, /clientKeyOf\(request\)/);
  assert.doesNotMatch(source, /用户不存在|账号不存在/);
});

test("私有找回操作必须登录并校验当前密码", () => {
  const source = readFileSync(recoveryPath, "utf8");
  assert.match(source, /getSessionUser\(request\)/);
  assert.match(source, /verifyPassword\(/);
  assert.match(source, /需要登录/);
});

test("管理员 API 校验管理员会话并只返回 15 分钟链接", () => {
  const source = readFileSync(adminPath, "utf8");
  assert.match(source, /isAdmin/);
  assert.match(source, /createAdminResetToken/);
  assert.match(source, /expiresAt/);
  assert.doesNotMatch(source, /passwordHash/);
});

test("注册原子生成恢复码，登录与改密使用账号会话版本", () => {
  const source = readFileSync(authPath, "utf8");
  assert.match(source, /createUserWithRecoveryCodes/);
  assert.match(source, /recoveryCodes/);
  assert.match(source, /sessionCookieHeader\(row\.id, row\.tokenVersion\)/);
  assert.match(source, /changePassword\(/);
  assert.match(source, /sessionCookieHeader\(current\.id, newTokenVersion\)/);
});
