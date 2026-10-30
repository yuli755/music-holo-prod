/**
 * L3 chunk 自愈 · 真实浏览器运行时探针（补单测与 e2e 都够不着的一段）
 * ------------------------------------------------------------------
 * 手法：route 拦截，把入口里引用的一个 /_next/static/....js 请求打成 500
 *      → 触发 script 资源加载失败（生产构建是打包 bundle，没有懒加载 chunk，
 *        所以用「静态 js 资源失败」模拟部署换代后的 chunk 404，走的正是
 *        GlobalErrorBootstrap 里 onError 的资源失败分支）；
 *      → 期望页面**自动发起一次 reload**（导航发生），且 sessionStorage 留下重载标记。
 * 环境限制诚实说明：用「被拦的 js 恒失败」模拟，正好也验证防死循环 ——
 *      reload 后同一 js 再次失败时，60s 窗口内不得再次 reload。
 * BASE 默认 :3001。node quality-verification/verify/chunk-reload.mjs
 */
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://localhost:3001";
const out = [];
const ok = (n, c, x = "") => out.push(`${c ? "PASS" : "FAIL"} ${n}${x ? " — " + x : ""}`);

const browser = await chromium.launch({
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
});
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, locale: "zh-CN" });
const page = await ctx.newPage();

let blockedPath = null; // 选定要拦截的 chunk 路径（从入口 HTML 里现挑一个带 hash 的 static js）
let reloadHappened = 0;
page.on("framenavigated", (f) => {
  if (f === page.mainFrame() && blockedPath) reloadHappened++;
});

// 第一次访问先不拦截：挑一个 static js，注册持久拦截
await ctx.route("**/_next/static/**", async (route) => {
  const url = route.request().url();
  // startsWith：我们插入的探针 URL 会带 ?cb= 参数后缀
  if (blockedPath && url.startsWith(blockedPath)) {
    await route.fulfill({ status: 500, body: "probe-blocked" });
    return;
  }
  await route.continue();
});

try {
  await page.goto(BASE, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(3500);

  // 从入口 HTML/脚本列表挑一个 static js 作为"消失的 chunk"
  blockedPath = await page.evaluate(() => {
    const s = [...document.querySelectorAll("script[src]")].map((x) => x.src).filter((u) => /\/_next\/static\/.+\.js/.test(u));
    return s[0] || null;
  });
  ok("入口存在可拦截的 static chunk", !!blockedPath, blockedPath ? blockedPath.split("/").pop() : "无");
  if (!blockedPath) throw new Error("没有 static 脚本可拦（可能构建结构变化）");

  // 触发一次「资源加载失败」：动态插入一个指向被拦路径的同页 script 不算 window error 冒泡，
  // 改走真实路径 —— 直接手动派发同款事件不可信，我们用真失败：插入被拦 URL 的 script，
  // 浏览器的 error 事件（capture 阶段）会命中 GlobalErrorBootstrap.onError。
  const before = await page.evaluate((u) => {
    const s = document.createElement("script");
    s.src = u + "&cb=" + Date.now();
    document.head.appendChild(s);
    return window.sessionStorage.getItem("music-holo-err-reload:" + window.location.pathname);
  }, blockedPath);
  ok("决策前无重载标记", before === null, `before=${before}`);

  await page.waitForTimeout(1200);
  const marked = await page.evaluate(
    (u) => window.sessionStorage.getItem("music-holo-err-reload:" + u),
    "/" // SPA 单页，pathname 恒为 /
  );
  // 注意：如果 reload 已发生，sessionStorage 在导航后仍是新文档，标记应还在（sessionStorage 跟随标签页）
  const reloaded = reloadHappened > 0;
  ok("chunk 失败触发一次整页重载（或已落重载标记）", reloaded || marked !== null, `nav=${reloadHappened} mark=${marked ? "有" : "无"}`);

  // 防死循环：当前页若再抛一次同类失败，不应再次导航（60s 窗口内）
  await page.waitForTimeout(1500);
  const navNow = reloadHappened;
  await page.evaluate((u) => {
    const s = document.createElement("script");
    s.src = u + "&cb2=" + Date.now();
    document.head.appendChild(s);
  }, blockedPath);
  await page.waitForTimeout(1500);
  ok("60s 防重载死循环窗口生效", reloadHappened === navNow, `nav ${navNow} → ${reloadHappened}`);
} catch (e) {
  ok("脚本级", false, String(e).slice(0, 160));
}

console.log(out.join("\n"));
const fails = out.filter((l) => l.startsWith("FAIL")).length;
console.log(`\n== ${out.length - fails}/${out.length} ==`);
await browser.close();
process.exit(fails ? 1 : 0);
