import assert from "node:assert/strict";
import { test } from "node:test";

const { readAdminResponse } = await import("../../../src/lib/adminResponse.ts");

test("管理页面读取成功数据", async () => {
  const response = Response.json({ success: true, data: { total: 45 } });
  assert.deepEqual(await readAdminResponse(response, "加载失败"), { total: 45 });
});

test("空的 500 响应显示操作和状态码，不泄漏 JSON 解析异常", async () => {
  await assert.rejects(readAdminResponse(new Response(null, { status: 500 }), "审计日志加载失败"), { message: "审计日志加载失败（HTTP 500）" });
});

test("代理 HTML 错误页和损坏 JSON 使用可读的错误提示", async () => {
  await assert.rejects(readAdminResponse(new Response("<h1>Bad gateway</h1>", { status: 502 }), "系统面板加载失败"), { message: "系统面板加载失败（HTTP 502）" });
  await assert.rejects(readAdminResponse(new Response('{"success":'), "系统面板加载失败"), { message: "系统面板加载失败（HTTP 200）" });
});

test("保留服务端登录和业务错误", async () => {
  await assert.rejects(readAdminResponse(Response.json({ success: false, error: "需要管理员登录" }, { status: 401 }), "加载失败"), { message: "需要管理员登录" });
  await assert.rejects(readAdminResponse(Response.json({ success: false, error: "请再次输入当前管理员密码" }, { status: 403 }), "清理失败"), { message: "请再次输入当前管理员密码" });
});

test("缺少数据或异常响应结构不能伪装成成功", async () => {
  for (const body of [null, [], "unexpected", { success: true }, { success: true, data: null }, { success: false, error: {} }]) {
    await assert.rejects(readAdminResponse(Response.json(body), "加载失败"), { message: "加载失败（HTTP 200）" });
  }
});
