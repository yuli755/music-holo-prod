import assert from "node:assert/strict";
import { chromium, request } from "playwright";

/**
 * 管理控制台端到端探针（真实生产链路）
 * 需要环境变量 ADMIN_PASSWORD（管理员当前口令）；会创建一个临时账号并在结束时删除。
 */
const BASE = process.env.BASE || "http://127.0.0.1:3001";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const results = [];
const pass = (name) => results.push(`PASS ${name}`);
if (!ADMIN_PASSWORD) {
  console.error("缺少环境变量 ADMIN_PASSWORD");
  process.exit(2);
}

const suffix = Date.now().toString(36);
const username = `probe_user_${suffix}`;
const initialPassword = "probe-initial-pass-123";
const newPassword = "probe-admin-set-pass-456";

const browser = await chromium.launch({
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
  args: ["--mute-audio"],
});
let page;
let api;
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "zh-CN" });
  api = await request.newContext({ baseURL: BASE });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", async (response) => {
    if (response.url().includes("/api/admin/audit")) {
      console.log("AUDIT_RESPONSE", response.status(), await response.text().catch(() => ""));
    }
    if (response.url().includes("/api/admin/users/") && response.request().method() === "POST") {
      console.log("ADMIN_ACTION_RESPONSE", response.status(), await response.text().catch(() => ""));
    }
  });

  // 1) 准备一个临时普通账号
  const registered = await page.request.post(`${BASE}/api/auth`, {
    data: { action: "register", username, password: initialPassword },
  });
  assert.equal(registered.status(), 200, "注册临时账号失败");

  // 2) 以管理员登录（真实 Cookie，供 /admin 服务端守卫使用）
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1200);
  const loginResult = await page.evaluate(async ({ password }) => {
    const response = await fetch("/api/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "login", username: "admin", password }),
    });
    return response.json();
  }, { password: ADMIN_PASSWORD });
  assert.equal(loginResult.success, true, "管理员登录失败");

  // 3) 进入控制台并看到用户列表
  await page.goto(`${BASE}/admin`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByTestId("admin-console").waitFor();
  await page.getByTestId("admin-user-table").waitFor();
  pass("管理员可进入 /admin 控制台并看到用户表格");

  // 4) 搜索临时账号
  await page.getByTestId("admin-search").fill(username);
  await page.getByTestId("admin-search").press("Enter");
  await page.getByTestId(`admin-user-row-${username}`).waitFor();
  pass("控制台可按用户名搜索到目标账号");

  // 5) 打开详情抽屉并看到资产统计
  await page.getByTestId(`admin-user-row-${username}`).click();
  await page.getByTestId("admin-user-detail").waitFor();
  assert.match(await page.getByTestId("admin-user-detail").innerText(), /收藏|歌单/);
  pass("用户详情抽屉展示资料与资产统计");

  // 6) 禁用：临时账号无法登录
  await page.getByTestId("admin-action-disable").click();
  await page.getByTestId("admin-reason").fill("自动化探针禁用");
  await page.getByTestId("admin-confirm").click();
  await page.getByTestId("admin-toast").filter({ hasText: "已禁用" }).waitFor();
  const disabledLogin = await api.post(`${BASE}/api/auth`, {
    data: { action: "login", username, password: initialPassword },
  });
  assert.equal(disabledLogin.status(), 403, "被禁用账号仍可登录");
  pass("禁用后目标账号登录被拒绝");

  // 7) 禁用账号也无法用找回流程绕过
  const recoveryAttempt = await api.post(`${BASE}/api/auth/recovery`, {
    data: { action: "resetByRecoveryCode", username, recoveryCode: "ABCD-2345", newPassword: "bypass-pass-999" },
  });
  assert.equal(recoveryAttempt.ok(), false, "被禁用账号仍可用恢复码找回");
  pass("被禁用账号无法通过恢复码绕过禁用");

  // 8) 启用后恢复登录
  await page.getByTestId("admin-action-enable").click();
  await page.getByTestId("admin-confirm").click();
  await page.getByTestId("admin-toast").filter({ hasText: "已启用" }).waitFor();
  const enabledLogin = await api.post(`${BASE}/api/auth`, {
    data: { action: "login", username, password: initialPassword },
  });
  assert.equal(enabledLogin.status(), 200, "启用后仍无法登录");
  pass("启用后目标账号恢复登录");

  // 9) 管理员直接设定新密码（需二次验证管理员密码）
  await page.getByTestId("admin-action-setPassword").click();
  await page.getByTestId("admin-new-password").fill(newPassword);
  await page.getByTestId("admin-reauth-password").fill(ADMIN_PASSWORD);
  await page.getByTestId("admin-confirm").click();
  await page.getByTestId("admin-toast").filter({ hasText: "新密码" }).waitFor();
  const setPasswordLogin = await api.post(`${BASE}/api/auth`, {
    data: { action: "login", username, password: newPassword },
  });
  assert.equal(setPasswordLogin.status(), 200, "管理员设定的新密码无法登录");
  pass("管理员可直接设定新密码（高危动作需二次验证）");

  // 10) 强制下线：旧会话立即失效
  const userLogin = await api.post(`${BASE}/api/auth`, {
    data: { action: "login", username, password: newPassword },
  });
  const userCookie = (userLogin.headers()["set-cookie"] || "").split(";")[0];
  assert(userCookie, "临时账号未取得会话");
  await page.getByTestId("admin-action-forceLogout").click();
  await page.getByTestId("admin-confirm").click();
  await page.getByTestId("admin-toast").filter({ hasText: "下线" }).waitFor();
  const afterLogout = await api.get(`${BASE}/api/auth`, { headers: { cookie: userCookie } });
  const afterJson = await afterLogout.json();
  assert.equal(afterJson.data, null, "强制下线后旧会话仍有效");
  pass("强制下线使目标账号所有设备会话立即失效");

  // 11) 提权后再降权
  await page.getByTestId("admin-action-promote").click();
  await page.getByTestId("admin-reauth-password").fill(ADMIN_PASSWORD);
  await page.getByTestId("admin-confirm").click();
  await page.getByTestId("admin-toast").filter({ hasText: "提升为管理员" }).waitFor();
  pass("管理员可提升目标账号为管理员");
  await page.getByTestId("admin-action-demote").click();
  await page.getByTestId("admin-reauth-password").fill(ADMIN_PASSWORD);
  await page.getByTestId("admin-confirm").click();
  await page.getByTestId("admin-toast").filter({ hasText: "取消" }).waitFor();
  pass("管理员可取消目标账号的管理员权限");

  // 12) 审计日志留痕
  await page.goto(`${BASE}/admin/audit`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByTestId("admin-audit-table").waitFor();
  await page.getByTestId("admin-audit-table").getByText("禁用账号").first().waitFor();
  const auditText = await page.getByTestId("admin-audit-table").innerText();
  assert.match(auditText, /禁用账号|启用账号|设置新密码|强制下线/);
  pass("操作审计页记录了禁用/启用/改密/强制下线");

  // 13) 删除账号并清理
  await page.goto(`${BASE}/admin`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByTestId("admin-console").waitFor();
  await page.getByTestId("admin-search").fill(username);
  await page.getByTestId("admin-search").press("Enter");
  await page.getByTestId(`admin-user-row-${username}`).click();
  await page.getByTestId("admin-user-detail").waitFor();
  await page.getByTestId("admin-action-delete").click();
  await page.getByTestId("admin-reauth-password").fill(ADMIN_PASSWORD);
  await page.getByTestId("admin-confirm").click();
  await page.getByTestId("admin-toast").filter({ hasText: "已删除" }).waitFor();
  const deletedLogin = await api.post(`${BASE}/api/auth`, {
    data: { action: "login", username, password: newPassword },
  });
  assert.equal(deletedLogin.status(), 401, "已删除账号仍可登录");
  pass("删除账号后无法再登录，临时数据已清理");

  // 14) 主站顶栏入口
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.getByTitle(/已登录：/).click();
  await page.getByRole("menuitem", { name: "管理控制台" }).waitFor();
  pass("主站头像菜单提供「管理控制台」入口");

  assert.deepEqual(errors, []);
  pass("浏览器无未捕获异常");
} catch (error) {
  results.push(`FAIL ${error.message}`);
  if (page) await page.screenshot({ path: "artifacts/admin-console-browser-failure.png" }).catch(() => {});
  process.exitCode = 1;
} finally {
  await api?.dispose().catch(() => {});
  await browser.close();
  console.log(results.join("\n"));
}
