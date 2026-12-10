/**
 * 浏览器环境验证离线横幅逻辑（设备离线时的替代验证）
 * 用 Playwright 打开本地开发服，走与真机探针相同的断言。
 * 用法：node quality-verification/verify/probe-web-offline.mjs [url]
 */
import { chromium } from "playwright";

const URL_BASE = process.argv[2] || "http://localhost:3212/";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " :: " + detail : ""}`);
};

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();

await page.goto(URL_BASE, { waitUntil: "networkidle", timeout: 60000 });
await page.waitForTimeout(1500);

const readState = () =>
  page.evaluate(() => ({
    online: navigator.onLine,
    offlineBanner: document.body.textContent.includes("当前离线"),
    rows: document.querySelectorAll("li").length,
  }));

console.log("=== 1) 在线基线 ===");
const base = await readState();
check("基线在线", base.online === true);
check("无离线横幅", base.offlineBanner === false);

console.log("\n=== 2) 模拟离线（断网）===");
await context.setOffline(true);
await page.evaluate(() => window.dispatchEvent(new Event("offline")));
await page.waitForTimeout(1500);
const offline = await readState();
check("navigator.onLine = false", offline.online === false, `online=${offline.online}`);
check("出现离线横幅", offline.offlineBanner === true);

console.log("\n=== 3) 恢复在线 ===");
await context.setOffline(false);
await page.evaluate(() => window.dispatchEvent(new Event("online")));
await page.waitForTimeout(1500);
const online = await readState();
check("navigator.onLine 恢复", online.online === true);
check("离线横幅消失", online.offlineBanner === false);

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
