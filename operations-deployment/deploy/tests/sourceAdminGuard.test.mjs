import assert from 'node:assert/strict';
import { test } from 'node:test';
import { register } from 'node:module';
register(new URL('./aliasHooks.mjs', import.meta.url));
const { guardSourceResponse, assertSourceOk } = await import('../../../src/lib/sourceAdminGuard.ts');

function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

test("401 响应被判定为管理员鉴权失败", async () => {
  const outcome = await guardSourceResponse(response(401, { success: false, error: "需要管理员权限：请以管理员账号登录，或在请求头携带 x-admin-token" }));
  assert.equal(outcome.kind, "admin-auth");
  assert.match(outcome.message, /管理员令牌/);
});

test("200 但 success=false 的业务错误保持业务错误", async () => {
  const outcome = await guardSourceResponse(response(200, { success: false, error: "音源不存在" }));
  assert.equal(outcome.kind, "business");
  assert.equal(outcome.message, "音源不存在");
});

test("删除操作返回 401 不得被当成成功", async () => {
  const outcome = await guardSourceResponse(response(401, { success: false, error: "需要管理员权限" }));
  assert.notEqual(outcome.kind, "ok");
});

test("成功响应返回 ok", async () => {
  const outcome = await guardSourceResponse(response(200, { success: true, data: { id: 1 } }));
  assert.equal(outcome.kind, "ok");
  assert.deepEqual(outcome.data, { id: 1 });
});

test("403/500 即使带 JSON 或 success=true 也不能显示成功", async () => {
  for (const status of [403, 500]) {
    for (const body of [{ error: "写入被拒绝" }, { success: true, data: { id: 1 } }]) {
      const outcome = await guardSourceResponse(response(status, body));
      assert.equal(outcome.kind, "business");
    }
  }
});

test("200 非 JSON、空响应和缺少 success 的响应不得显示成功", async () => {
  for (const body of [null, {}, { data: { id: 1 } }]) {
    assert.equal((await guardSourceResponse(response(200, body))).kind, "business");
  }
  const invalid = { ok: true, status: 200, json: async () => { throw new SyntaxError("invalid JSON"); } };
  await assert.rejects(() => assertSourceOk(invalid), /响应|失败/);
});

test("远程导入响应保留 code/meta，删除成功允许不含 data", async () => {
  const remote = { success: true, code: "// LX source", meta: { name: "测试源" } };
  assert.deepEqual(await assertSourceOk(response(200, remote)), remote);
  assert.deepEqual(await assertSourceOk(response(200, { success: true })), { success: true });
});

test("assertSourceOk 对 401 抛出可识别错误，对业务错误抛出原文", async () => {
  await assert.rejects(
    () => assertSourceOk(response(401, { success: false, error: "需要管理员权限" }), "删除失败"),
    /管理员令牌/
  );
  await assert.rejects(
    () => assertSourceOk(response(200, { success: false, error: "音源不存在" }), "删除失败"),
    /音源不存在/
  );
});
