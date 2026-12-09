import assert from "node:assert/strict";
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:3001";
const results = [];
const pass = (name) => results.push(`PASS ${name}`);
const browser = await chromium.launch({
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
  args: ["--mute-audio"],
});
let page;
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "zh-CN" });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  let loggedIn = true;
  let recoveryStatus = { recoveryCodesRemaining: 8, securityQuestion: null, hasSecurityAnswer: false };
  const recoveryCodes = ["ABCD-2345", "EFGH-6789", "JKLM-PQRS", "TUVW-XYZ1", "2345-ABCD", "6789-EFGH", "PQRS-JKLM", "YZ1T-UVWX"];
  let generatedCodes = null;
  let adminLink = "http://127.0.0.1:3001/?passwordReset=admin-token";

  await page.route(/\/api\/auth(?:\?|$)/, async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      return route.fulfill({ json: { success: true, data: loggedIn ? { id: 3, username: "testadmin", displayName: "测试管理员", isAdmin: true } : null, publicRegisterEnabled: true } });
    }
    const body = request.postDataJSON();
    if (body.action === "register") {
      return route.fulfill({ json: { success: true, data: { id: 9, username: body.username, isAdmin: false }, recoveryCodes } });
    }
    if (body.action === "login") return route.fulfill({ json: { success: true, data: { id: 9, username: body.username, isAdmin: false } } });
    return route.fulfill({ json: { success: true } });
  });

  await page.route(/\/api\/auth\/recovery(?:\?|$)/, async (route) => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: { success: true, data: recoveryStatus } });
    const body = request.postDataJSON();
    if (body.action === "regenerateRecoveryCodes") {
      generatedCodes = recoveryCodes;
      recoveryStatus = { ...recoveryStatus, recoveryCodesRemaining: 8 };
      return route.fulfill({ json: { success: true, data: { recoveryCodes } } });
    }
    if (body.action === "setSecurityQuestion") {
      recoveryStatus = { ...recoveryStatus, securityQuestion: body.question, hasSecurityAnswer: true };
      return route.fulfill({ json: { success: true, message: "密保问题已保存" } });
    }
    if (body.action === "resetByRecoveryCode") {
      return route.fulfill({ json: { success: true, message: "密码已重置，请使用新密码登录" } });
    }
    return route.fulfill({ json: { success: true, message: "操作成功" } });
  });

  await page.route(/\/api\/auth\/admin(?:\?|$)/, async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      return route.fulfill({ json: { success: true, data: [{ id: 3, username: "testadmin", displayName: "测试管理员", isAdmin: true, recoveryCodesRemaining: 8, hasSecurityQuestion: false, activeResetLinks: 0 }] } });
    }
    return route.fulfill({ json: { success: true, data: { userId: 3, username: "testadmin", url: adminLink, expiresAt: new Date(Date.now() + 900000).toISOString(), expiresInMinutes: 15 } } });
  });

  await page.route(/\/api\/sources(?:\?|$)/, (route) => route.fulfill({ json: { success: true, data: [] } }));

  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByTitle("已登录：测试管理员").click();
  await page.getByRole("menuitem", { name: "设置中心" }).click();
  await page.getByTestId("settings-section-account").click();
  await page.getByTestId("account-recovery-panel").waitFor();
  pass("账号安全页展示恢复码与密保问题入口");

  await page.getByTestId("recovery-current-password").fill("current-password");
  await page.getByTestId("recovery-regenerate").click();
  await page.getByTestId("recovery-codes-list").waitFor();
  assert.equal(await page.getByTestId("recovery-codes-list").locator("li").count(), 8);
  assert.ok(generatedCodes);
  pass("重新生成恢复码展示 8 组一次性恢复码");

  await page.getByTestId("recovery-current-password").fill("current-password");
  await page.getByTestId("recovery-question").selectOption({ label: "你第一只宠物的名字是什么？" });
  await page.getByTestId("recovery-answer").fill("小白");
  await page.getByTestId("recovery-save-question").click();
  await page.getByText("密保问题已保存").waitFor();
  pass("密保问题可设置并显示保存结果");

  assert.equal(await page.getByTestId("admin-reset-panel").count(), 0);
  assert.equal(await page.getByTestId("admin-console-quick-entry").count(), 1);
  pass("账号安全已移除管理员重置冗余面板，管理员控制台提供统一入口");

  loggedIn = false;
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.getByTitle("登录或注册账号").click();
  await page.getByTestId("auth-dialog").waitFor();
  await page.getByRole("button", { name: "忘记密码？" }).click();
  await page.getByTestId("auth-tab-recover").waitFor();
  await page.getByTestId("auth-recover-method-recoveryCode").click();
  await page.getByTestId("auth-username").fill("testuser");
  await page.getByTestId("auth-recover-credential").fill("ABCD-2345");
  await page.getByTestId("auth-recover-password").fill("new-safe-password");
  await page.getByTestId("auth-recover-submit").click();
  await page.getByTestId("auth-dialog").getByText("密码已重置，请使用新密码登录").waitFor();
  pass("登录弹窗可用恢复码重置密码");

  await page.getByTestId("auth-tab-register").click();
  await page.getByTestId("auth-username").fill("new-recovery-user");
  await page.getByTestId("auth-password").fill("register-password-123");
  await page.getByTestId("auth-submit").click();
  await page.getByTestId("auth-recovery-codes").waitFor();
  assert.equal(await page.getByTestId("auth-recovery-codes").locator("li").count(), 8);
  pass("注册后一次性展示 8 组恢复码并要求保存");

  await page.goto(`${BASE}/?passwordReset=admin-token`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.getByTestId("auth-dialog").waitFor();
  await page.getByTestId("auth-recover-password").waitFor();
  assert.equal(await page.getByTestId("auth-recover-method-token").getAttribute("aria-pressed"), "true");
  pass("管理员临时链接自动打开新密码表单");

  assert.deepEqual(errors, []);
  pass("浏览器无未捕获异常");
} catch (error) {
  results.push(`FAIL ${error.message}`);
  if (page) await page.screenshot({ path: "artifacts/account-recovery-browser-failure.png" }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  console.log(results.join("\n"));
}
