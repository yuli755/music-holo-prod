/**
 * 断网队列行为验证（浏览器环境）
 * ------------------------------------------------------------------
 * 为什么不在真机跑 CDP 断网：App 的在线请求走 CapacitorHttp（原生层发请求），
 * CDP 的 Network.emulateNetworkConditions 只拦截 WebView 的 fetch/XHR，
 * **对原生 HTTP 完全无效** —— 实测断网后新歌仍能解析播放。
 *
 * 真机断网验证需要 USB 连接 + 关闭 WiFi。在此之前，用浏览器环境验证
 * 共享的失败分级逻辑（failureClass + autoSkip 条件），因为 Web 版走 fetch，
 * Playwright 的 offline 能真正让请求失败。
 *
 * 用法：node quality-verification/verify/probe-web-offline-queue.mjs [url]
 */
import { chromium } from "playwright";

const URL_BASE = process.argv[2] || "http://localhost:3213/";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " :: " + detail : ""}`);
};

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();

await page.goto(URL_BASE, { waitUntil: "networkidle", timeout: 90000 });
await page.waitForTimeout(2000);

const readState = () =>
  page.evaluate(() => {
    const body = document.body.textContent || "";
    const m = (body.match(/(\d{2}:\d{2})\s*\/\s*(\d{2}:\d{2})/g) || []).slice(-1)[0] || "";
    const parts = m.split("/").map((s) => s.trim());
    return {
      current: parts[0] || "",
      total: parts[1] || "",
      rows: document.querySelectorAll("li").length,
      offlineBanner: body.includes("当前离线"),
      globalHint: /网络或解析通道暂时不可用|请检查网络|已暂停自动切换/.test(body),
      skipToast: /已自动跳过/.test(body),
    };
  });

console.log("=== 1) 在线：搜索 ===");
await page.evaluate(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const input = [...document.querySelectorAll("input")].find((i) => (i.placeholder || "").includes("搜索歌曲"));
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(input, "李荣浩");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(400);
  const form = input.closest("form");
  form ? form.requestSubmit() : input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await sleep(9000);
});
const searched = await readState();
check("搜索有结果", searched.rows > 0, `rows=${searched.rows}`);

console.log("\n=== 2) 断网后点一首未播过的歌 ===");
// toast 通常 2~3 秒就消失，定时采样必然漏掉 → 用 MutationObserver 全程记录
await page.evaluate(() => {
  window.__holoToasts = [];
  const record = () => {
    const text = document.body.innerText || "";
    for (const kw of ["解析失败", "无法", "已自动跳过", "网络", "暂时不可用", "请检查", "未返回"]) {
      if (text.includes(kw)) {
        // 记录出现过的整句（截断），去重
        const m = text.match(new RegExp(`[^\\n]{0,20}${kw}[^\\n]{0,30}`));
        if (m && !window.__holoToasts.includes(m[0])) window.__holoToasts.push(m[0]);
      }
    }
  };
  window.__holoObserver = new MutationObserver(record);
  window.__holoObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
});

await context.setOffline(true);
await page.evaluate(() => window.dispatchEvent(new Event("offline")));
await page.waitForTimeout(1500);

await page.evaluate(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // 清解析缓存，确保必须走网络
  localStorage.removeItem("music-holo-resolve-cache");
  const rows = [...document.querySelectorAll("li")];
  const target = rows[Math.min(5, rows.length - 1)] || rows[0];
  if (target) target.click();
  await sleep(1200);
});

const observed = [];
for (let i = 0; i < 5; i++) {
  await page.waitForTimeout(4000);
  const s = await readState();
  observed.push(s);
  console.log(`  t+${(i + 1) * 4}s | ${s.current || "-"}/${s.total || "-"} | offline=${s.offlineBanner} | hint=${s.globalHint} | skip=${s.skipToast}`);
}

const captured = await page.evaluate(() => {
  window.__holoObserver?.disconnect();
  return window.__holoToasts || [];
});
console.log("  捕获到的提示文本:", captured.length ? captured.slice(0, 5) : "无");

check("断网横幅持续显示", observed.every((s) => s.offlineBanner));
check("出现可读的故障提示", captured.length > 0, captured.slice(0, 3).join(" / ") || "未捕获");
check("未出现连续自动跳过（拒绝空转）", !captured.some((t) => /已自动跳过 [2-9]/.test(t)));
// 全局故障不应导致连续跳歌：统计出现过的总时长种类
const totals = new Set(observed.map((s) => s.total).filter(Boolean));
check("未在整个队列上连续跳歌（总时长种类 ≤ 2）", totals.size <= 2, `观察到 ${totals.size} 种: ${[...totals].join(", ")}`);

console.log("\n=== 3) 恢复在线 ===");
await context.setOffline(false);
await page.evaluate(() => window.dispatchEvent(new Event("online")));
await page.waitForTimeout(2500);
const recovered = await readState();
check("离线横幅消失", recovered.offlineBanner === false);

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
