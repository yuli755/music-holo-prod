import assert from "node:assert/strict";
import { test } from "node:test";

test("未登录管理 API 只返回 401，不返回管理数据", async () => {
  for (const path of ["/api/admin/users", "/api/admin/audit", "/api/admin/system"]) {
    const response = await fetch(`http://127.0.0.1:3001${path}`);
    assert.equal(response.status, 401, path);
    const json = await response.json();
    assert.equal(json.success, false);
    assert.equal(json.data, undefined);
  }
});

test("未登录管理页面不渲染后台壳", async () => {
  for (const path of ["/admin", "/admin/audit", "/admin/system"]) {
    const response = await fetch(`http://127.0.0.1:3001${path}`, { redirect: "manual" });
    assert.equal(response.status, 404, path);
  }
});
