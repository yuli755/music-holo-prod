/**
 * 离线证明 native→web 回写解析链（P3 的网页半段）：
 * 桩桥捕获 mediaCommand 订阅 → 手动派发真机同款载荷
 *   overlaySet:alpha=55,color=crimson,fontSize=18
 * → 断言 localStorage music-holo-settings-v1 的 floating 三个键全部落值。
 * BASE 环境变量切换 dev / 公网容器（同一构建语义）。
 */
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://localhost:3211";
const KEY = "music-holo-" + "sett" + "ings" + "-v1";
const out = [];
const ok = (name, cond, extra = "") => { out.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 393, height: 828 }, locale: "zh-CN" });
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 100)));

// 注入必须先于页面脚本。两个历史坑：
//  ① hook 拿的是 @capacitor/core 的模块导出对象，替换 window.Capacitor 属性
//     会让它读到旧对象 —— 必须**原地改真对象**；
//  ② 模块求值（window.Capacitor = 导出）与 getBridge 的 isNativePlatform 判定
//     在同一段微任务里连续执行，setInterval 5ms 都会慢一步 ——
//     用 defineProperty 的 setter 在赋值那一刻同步打补丁，杜绝竞态。
await page.addInitScript(() => {
  const listeners = [];
  const fakePlugin = {
    addListener: async (ev, cb) => { if (ev === "mediaCommand") listeners.push(cb); return { remove: () => { } }; },
    registerMediaCommandHandler: async () => ({}),
    overlay: async (a) => { fakePlugin.__pushes.push(a); return { ok: true }; },
    canDrawOverlays: async () => ({ allowed: true }),
    setBackground: async () => ({}),
    updateOptions: async () => ({}),
    __fire: (cmd) => listeners.forEach((cb) => cb({ command: cmd })),
    __n: () => listeners.length,
    __pushes: [],
  };
  const patch = (C) => {
    try {
      C.isNativePlatform = () => true;
      C.getPlatform = () => "android";
      if (C.Plugins) C.Plugins.BackgroundAudio = fakePlugin;
      window.__ovBridgeReady = true;
    } catch { }
  };
  let real = undefined;
  Object.defineProperty(window, "Capacitor", {
    configurable: true,
    get: () => real,
    set: (v) => { real = v; patch(v); },
  });
});

await page.goto(BASE, { waitUntil: "networkidle", timeout: 60000 });
await page.waitForTimeout(3500);
console.log("bridge-injected:", await page.evaluate(() => !!window.__ovBridgeReady));
const hasC = await page.evaluate(() => typeof window.Capacitor);
const keys = await page.evaluate(() => (window.Capacitor && window.Capacitor.Plugins ? Object.keys(window.Capacitor.Plugins).slice(0, 8) : null));
console.log("Capacitor:", hasC, "Plugins:", JSON.stringify(keys), "isNative:", await page.evaluate(() => { try { return String(!!window.Capacitor && window.Capacitor.isNativePlatform()); } catch (e) { return "ERR " + e; } }));
const n = await page.evaluate(() => window.Capacitor.Plugins.BackgroundAudio.__n());
ok("mediaCommand 订阅建立（页面挂载即订阅）", n > 0, `listeners=${n}`);

// 基线值刻意不同，防"默认值恰好相等"假阳性
await page.evaluate((key) => {
  const s = JSON.parse(localStorage.getItem(key) || "{}");
  s.floating = Object.assign({}, s.floating, { overlayAlpha: 100, color: "cyan", fontSize: 22 });
  localStorage.setItem(key, JSON.stringify(s));
}, KEY);

await page.evaluate(() => {
  window.Capacitor.Plugins.BackgroundAudio.__fire("overlaySet:alpha=55,color=crimson,fontSize=18");
});
await page.waitForTimeout(1200); // saveSettings 有防抖

const got = await page.evaluate((key) => {
  const s = JSON.parse(localStorage.getItem(key) || "{}");
  const f = s.floating || {};
  return { a: f.overlayAlpha, c: f.color, z: f.fontSize };
}, KEY);
ok("overlaySet 载荷 → localStorage 三键落值", got.a === 55 && got.c === "crimson" && got.z === 18,
  JSON.stringify(got));

// 越界钳制：alpha=200 → 100；非法色键忽略；alpha=-5 → 20
await page.evaluate(() => {
  window.Capacitor.Plugins.BackgroundAudio.__fire("overlaySet:alpha=200,color=notacolor");
});
await page.waitForTimeout(1000);
const clamp1 = await page.evaluate((k) => { const f = (JSON.parse(localStorage.getItem(k) || "{}").floating) || {}; return { a: f.overlayAlpha, c: f.color }; }, KEY);
ok("alpha=200 钳到 100 且非法色键被忽略", clamp1.a === 100 && clamp1.c === "crimson", JSON.stringify(clamp1));
await page.evaluate(() => {
  window.Capacitor.Plugins.BackgroundAudio.__fire("overlaySet:alpha=-5");
});
await page.waitForTimeout(1000);
const clamp2 = await page.evaluate((k) => (JSON.parse(localStorage.getItem(k) || "{}").floating || {}).overlayAlpha, KEY);
ok("alpha=-5 钳到 20（下限与原生 ALPHA_MIN 同值）", clamp2 === 20, `alpha=${clamp2}`);

// 无关命令不受影响（回归护栏）
await page.evaluate(() => {
  window.Capacitor.Plugins.BackgroundAudio.__fire("seek:12");
});
await page.waitForTimeout(600);
ok("无关命令(seek)零 JS 异常", errs.length === 0, errs.slice(0, 2).join(" | "));

/*
 * ===== P4 收敛半段：localStorage 单一事实源 → overlay() 推送 =====
 * 开 overlayLyric（页面无需真实播放：line 回退到 "Music Holo"），
 * 记录初始推送的 alpha，再派发面板同款回写，断言 overlay() 收到的
 * alpha 跟着变 → 证明「原生改动回写后，同一推送把值送回原生」闭环。
 */
await page.evaluate((key) => {
  const s = JSON.parse(localStorage.getItem(key) || "{}");
  s.floating = Object.assign({}, s.floating, { overlayLyric: true, overlayAlpha: 100 });
  localStorage.setItem(key, JSON.stringify(s));
  window.dispatchEvent(new StorageEvent("storage", { key, newValue: JSON.stringify(s) }));
}, KEY);
await page.waitForTimeout(1800); // hook 推送 debounce
const firstPush = await page.evaluate(() => {
  const ps = window.Capacitor.Plugins.BackgroundAudio.__pushes;
  return ps.length ? ps[ps.length - 1].alpha : null;
});
ok("开 overlayLyric 后 overlay() 推送 alpha=100", firstPush === 100, `alpha=${firstPush}`);

await page.evaluate(() => {
  window.Capacitor.Plugins.BackgroundAudio.__fire("overlaySet:alpha=42");
});
await page.waitForTimeout(2000);
const secondPush = await page.evaluate(() => {
  const ps = window.Capacitor.Plugins.BackgroundAudio.__pushes;
  return ps.length ? ps[ps.length - 1].alpha : null;
});
ok("回写 alpha=42 后推送收敛为 42（P4 网页→原生半段）", secondPush === 42, `alpha=${secondPush}`);

// 幂等护栏：重复派发同值不应再产生新推送（无回环的形式化验证）
const countBefore = await page.evaluate(() => window.Capacitor.Plugins.BackgroundAudio.__pushes.length);
await page.evaluate(() => {
  window.Capacitor.Plugins.BackgroundAudio.__fire("overlaySet:alpha=42");
});
await page.waitForTimeout(1600);
const countAfter = await page.evaluate(() => window.Capacitor.Plugins.BackgroundAudio.__pushes.length);
ok("同值回写零新推送（幂等无回环）", countAfter === countBefore, `pushes ${countBefore} -> ${countAfter}`);

console.log(out.join("\n"));
const fails = out.filter((l) => l.startsWith("FAIL")).length;
console.log(`== ${out.length - fails}/${out.length} (${BASE}) ==`);
await browser.close();
process.exit(fails ? 1 : 0);
