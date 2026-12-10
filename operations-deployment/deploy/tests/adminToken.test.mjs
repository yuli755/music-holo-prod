import assert from 'node:assert/strict';
import { test } from 'node:test';
import { register } from 'node:module';
register(new URL('./aliasHooks.mjs', import.meta.url));
const { isAdminAuthError } = await import('../../../src/lib/adminToken.ts');

// 服务端 checkAdmin 返回的原始文案（src/lib/adminAuth.ts）必须能被识别，
// 否则前端 guard 不会弹出令牌输入框，用户只看到一句技术报错。
const SERVER_MESSAGES = [
  "需要管理员权限：请以管理员账号登录，或在请求头携带 x-admin-token",
  "需要管理员权限：请先登录管理员账号",
  "需要管理员令牌：请以管理员账号登录，或在请求头携带 x-admin-token",
];

test("服务端 401 文案能被识别为管理员鉴权错误", () => {
  for (const message of SERVER_MESSAGES) {
    assert.equal(isAdminAuthError(message), true, message);
  }
});

test("HTTP 401 状态文本也能被识别", () => {
  assert.equal(isAdminAuthError("HTTP 401 Unauthorized"), true);
  assert.equal(isAdminAuthError("401"), true);
});

test("普通业务错误不会被误判为鉴权错误", () => {
  assert.equal(isAdminAuthError("音源不存在"), false);
  assert.equal(isAdminAuthError("脚本内容不能为空"), false);
  assert.equal(isAdminAuthError("需要登录后查看收藏"), false);
  assert.equal(isAdminAuthError(""), false);
  assert.equal(isAdminAuthError(undefined), false);
});
