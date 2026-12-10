import assert from "node:assert/strict";
import { chromium } from "playwright";

// 所有音源写接口均被拦截；本探针不会修改生产数据库。
const BASE = process.env.BASE || "http://127.0.0.1:3001";
const WIDTH = Number(process.env.WIDTH || 1440);
const code = `/** @name 回归源 */
const {EVENT_NAMES,on,send}=globalThis.lx;
on(EVENT_NAMES.request,()=>Promise.resolve('https://example.com/test.mp3'));
send(EVENT_NAMES.inited,{sources:{wy:{name:'测试',type:'music',actions:['musicUrl'],qualitys:['128k']}}});`;
let sources = [
  { id: 1, name: "内置回归源", code, version: "1.0", enabled: true, isBuiltin: true, supportedPlatforms: ["netease"] },
  { id: 2, name: "自定义回归源", code, version: "1.0", enabled: false, isBuiltin: false, supportedPlatforms: ["netease"] },
];
let nextId = 100;
let nextError = null;
let lastWrite = null;
const token = "browser-regression-token";
const results = [];
const browser = await chromium.launch({
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
  args: ["--mute-audio"],
});
let page;
try {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 1000 }, locale: "zh-CN" });
  page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (error) => { errors.push(error.message); console.error("PAGE_ERROR", error.message); });
  page.on("requestfailed", (request) => {
    if (request.url().includes("/_next/")) console.error("SCRIPT_FAILED", request.url(), request.failure()?.errorText);
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && response.url().includes("/_next/")) console.error("SCRIPT_HTTP", response.status(), response.url());
  });
  page.on("dialog", (dialog) => dialog.accept());
  await page.route("**/api/auth", (route) => route.fulfill({ json: { success: true, data: null } }));
  await page.route(/\/api\/sources(?:\?.*)?$/, async (route) => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: { success: true, data: sources } });
    if (request.headers()["x-admin-token"] !== token) {
      return route.fulfill({ status: 401, json: { success: false, error: "需要管理员权限：请以管理员账号登录，或在请求头携带 x-admin-token" } });
    }
    if (nextError) {
      const failure = nextError; nextError = null;
      return route.fulfill({ status: failure.status, json: { success: false, error: failure.message } });
    }
    const body = request.method() === "DELETE" ? null : request.postDataJSON();
    lastWrite = { method: request.method(), body };
    if (request.method() === "POST") {
      sources = sources.map((source) => ({ ...source, enabled: false }));
      const source = { ...body, id: nextId++, version: "1.0", enabled: true, isBuiltin: false, supportedPlatforms: ["netease"] };
      sources.push(source);
      return route.fulfill({ json: { success: true, data: source } });
    }
    if (request.method() === "PUT") {
      sources = sources.map((source) => source.id === body.id ? { ...source, ...body } : { ...source, ...(body.enabled ? { enabled: false } : {}) });
      return route.fulfill({ json: { success: true, data: sources.find((source) => source.id === body.id) } });
    }
    const id = Number(new URL(request.url()).searchParams.get("id"));
    const active = sources.find((source) => source.id === id)?.enabled;
    sources = sources.filter((source) => source.id !== id);
    if (active) sources[0].enabled = true;
    return route.fulfill({ json: { success: true } });
  });
  await page.route("**/api/sources/import", (route) => route.fulfill({ json: { success: true, code, fileName: "remote.js", meta: { name: "远程回归源" }, size: code.length } }));
  const ready = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/sources" && response.request().method() === "GET");
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await ready;
  await page.getByTitle("音源中枢：导入 / 授权 / 测速").filter({ visible: true }).click();
  const drawer = page.locator("aside").filter({ has: page.getByRole("heading", { name: "音源中枢" }) });
  await drawer.getByRole("button", { name: /添加音源脚本/ }).click();
  await drawer.getByRole("button", { name: "新建模板", exact: true }).click();
  await drawer.getByRole("button", { name: "登录管理员账号", exact: true }).waitFor();
  assert.match(await drawer.getByRole("status").innerText(), /管理员/);
  results.push("PASS 401 显示完整错误、管理员登录及令牌入口");
  await drawer.getByRole("button", { name: "登录管理员账号", exact: true }).click();
  await page.getByTestId("auth-dialog").waitFor();
  await page.getByTestId("auth-close").click();
  results.push("PASS 管理员登录入口打开现有登录窗口");
  const tokenInput = drawer.getByRole("textbox", { name: "管理员令牌" });
  await tokenInput.fill(token);
  await tokenInput.locator("..").getByRole("button", { name: "保存", exact: true }).click();
  await drawer.getByRole("button", { name: "新建模板", exact: true }).click();
  await drawer.getByPlaceholder("脚本名称").waitFor();
  assert.equal(lastWrite.method, "POST");
  results.push("PASS 模板新增携带已保存令牌并进入编辑器");
  await drawer.getByPlaceholder("脚本名称").fill("编辑后的回归源");
  await drawer.getByRole("textbox", { name: "音源脚本代码" }).fill(code + "\n// edited");
  await drawer.getByRole("button", { name: "保存", exact: true }).click();
  await drawer.getByRole("status").filter({ hasText: "已保存并通过" }).waitFor();
  assert.equal(lastWrite.method, "PUT");
  assert.equal(sources.at(-1).name, "编辑后的回归源");
  assert.match(sources.at(-1).code, /edited/);
  results.push("PASS 编辑保存名称与代码并刷新列表");
  nextError = { status: 403, message: "不允许删除此测试音源" };
  await drawer.getByTitle("删除", { exact: true }).last().click();
  await drawer.getByRole("status").filter({ hasText: "不允许删除此测试音源" }).waitFor();
  assert(sources.some((source) => source.name === "编辑后的回归源"));
  results.push("PASS 删除被拒后显示真实错误并保留条目");
  await drawer.getByTitle("删除", { exact: true }).last().click();
  await drawer.getByRole("status").filter({ hasText: "已删除" }).waitFor();
  assert(!sources.some((source) => source.name === "编辑后的回归源"));
  await drawer.getByRole("button", { name: "另存为新音源", exact: true }).waitFor();
  results.push("PASS 删除成功同步列表与编辑器选择");
  await drawer.getByRole("button", { name: "另存为新音源", exact: true }).click();
  await drawer.getByRole("status").filter({ hasText: "已另存为自定义音源" }).waitFor();
  assert.equal(lastWrite.method, "POST");
  assert.equal(sources[0].code, code);
  assert.equal(sources.at(-1).isBuiltin, false);
  results.push("PASS 内置源修改另存副本并保留原内置源");
  await drawer.getByPlaceholder("https://.../xxx.js").fill("https://example.com/remote.js");
  await drawer.getByRole("button", { name: "拉取", exact: true }).click();
  await drawer.getByRole("status").filter({ hasText: "已导入并自动授权生效：远程回归源" }).waitFor();
  assert.equal(sources.at(-1).name, "远程回归源");
  results.push("PASS URL 拉取与新增均通过响应守卫");
  assert.deepEqual(errors, []);
  results.push("PASS 浏览器无未捕获异常");
  await page.screenshot({ path: "artifacts/source-management-browser.png" });
} catch (error) {
  if (page) {
    await page.screenshot({ path: "artifacts/source-management-browser-failure.png" }).catch(() => {});
    console.log("HEADINGS", await page.locator("h2,h3").allTextContents());
    console.log("DRAWERS", await page.locator("aside").allTextContents());
  }
  results.push(`FAIL ${error.message}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  console.log(results.join("\n"));
}
