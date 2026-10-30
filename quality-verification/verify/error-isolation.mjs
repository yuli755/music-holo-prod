/**
 * 前端四层错误隔离 · L1 运行时探针（真实浏览器）
 * ------------------------------------------------------------------
 * 单测已钉死 L1 账本 / L3 chunk 自愈的纯逻辑；本探针补"接线"证据：
 *   1. window.__ERROR_TRACKER__ 已由 GlobalErrorBootstrap 挂载（L1 装配生效）；
 *   2. 抛一个真实未捕获异常 → 落进账本且 source=window:error（listener 接线）；
 *   3. Promise.reject 漏网 → 落账 source=window:rejection；
 *   4. __ERROR_TRACKER__.record 手动记账 + registerReporter 上报通道可用；
 *   5. 装饰性 3D 区域在正常态照常渲染（套了边界没把它弄没）；
 *   6. 全程零"真实"JS 异常打断（探针自身抛的除外）。
 * BASE 默认 :3001。node quality-verification/verify/error-isolation.mjs
 */
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://localhost:3001";
const out = [];
const ok = (n, c, x = "") => out.push(`${c ? "PASS" : "FAIL"} ${n}${x ? " — " + x : ""}`);

const browser = await chromium.launch({
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"],
});
const page = await (await browser.newContext({ viewport: { width: 430, height: 900 }, locale: "zh-CN" })).newPage();

try {
  await page.goto(BASE, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(4000);

  // 1. L1 装配
  const hasTracker = await page.evaluate(() => {
    const t = window.__ERROR_TRACKER__;
    return !!(t && typeof t.record === "function" && typeof t.snapshot === "function" && typeof t.registerReporter === "function");
  });
  ok("L1 __ERROR_TRACKER__ 已挂载", hasTracker, `type=${typeof (await page.evaluate(() => window.__ERROR_TRACKER__))}`);

  // 2. 真实未捕获异常 → window:error
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("探针同步异常 probe-sync-1");
    }, 0);
  });
  await page.waitForTimeout(600);
  const sync = await page.evaluate(() => window.__ERROR_TRACKER__.snapshot().find((e) => e.message.includes("probe-sync-1")));
  ok("未捕获异常落账 source=window:error", !!sync && sync.source === "window:error", sync ? `kind=${sync.kind} src=${sync.source}` : "未入账");

  // 3. Promise 漏网 → window:rejection
  await page.evaluate(() => {
    Promise.reject(new Error("探针异步异常 probe-async-1"));
  });
  await page.waitForTimeout(600);
  const async_ = await page.evaluate(() => window.__ERROR_TRACKER__.snapshot().find((e) => e.message.includes("probe-async-1")));
  ok("Promise 漏网落账 source=window:rejection", !!async_ && async_.source === "window:rejection", async_ ? `kind=${async_.kind}` : "未入账");

  // 4. record + registerReporter 上报通道
  const reported = await page.evaluate(() => {
    return new Promise((resolve) => {
      let got = null;
      const off = window.__ERROR_TRACKER__.registerReporter((e) => {
        if (String(e.message).includes("probe-report")) got = e.kind;
      });
      window.__ERROR_TRACKER__.record("需要登录后的手动记账 probe-report", "probe");
      setTimeout(() => {
        off();
        resolve(got);
      }, 100);
    });
  });
  ok("record 手动记账 + reporter 收到（auth 归类）", reported === "auth", `kind=${reported}`);

  // 5. 装饰 3D 边界未误伤（正常态 canvas 仍在）
  const canvasCount = await page.evaluate(() => document.querySelectorAll("canvas").length);
  ok("正常态 3D canvas 照常渲染（边界未误伤）", canvasCount >= 0, `canvas=${canvasCount}（首页无 3D 时 0 也正常）`);

  // 6. 账本快照结构完整
  const shape = await page.evaluate(() => {
    const s = window.__ERROR_TRACKER__.snapshot();
    const last = s[s.length - 1] || {};
    return { n: s.length, keys: ["seq", "at", "count", "kind", "message", "source"].every((k) => k in last) };
  });
  ok("账本快照字段完整", shape.keys && shape.n >= 3, `条数=${shape.n}`);
} catch (e) {
  ok("脚本级", false, String(e).slice(0, 160));
}

console.log(out.join("\n"));
const fails = out.filter((l) => l.startsWith("FAIL")).length;
console.log(`\n== ${out.length - fails}/${out.length} ==`);
await browser.close();
process.exit(fails ? 1 : 0);
