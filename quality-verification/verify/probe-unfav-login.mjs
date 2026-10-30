/**
 * 上线前诊断 · 未登录点心形必须引导登录（而非「未知错误」）
 * 背景：UI 功能矩阵实测发现后端 401 AUTH_REQUIRED 被前端退化成 UNKNOWN，
 * toast 弹「未知错误」。修复 = errors.ts 新增 AUTH_REQUIRED 码 +
 * services 透传结构化 code + useLibrary 检测后拉起 AuthModal。
 * 本探针在**未登录全新浏览器**上验证修复后的行为。
 * 运行：node quality-verification/verify/probe-unfav-login.mjs   （BASE 默认 :3001）
 */
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://localhost:3001";
const TAG = process.env.TAG || (BASE.includes("3211") ? "dev" : "prod");
const out = [];
const check = (n, ok, x = "") => out.push(`${ok ? "PASS" : "FAIL"} ${n}${x ? " — " + x : ""}`);

const browser = await chromium.launch({
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"],
});
const page = await (await browser.newContext({ viewport: { width: 430, height: 900 }, locale: "zh-CN" })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message.slice(0, 140)));

const visible = (s) => page.locator(s).locator("visible=true").first();
const toastText = () => page.evaluate(() => (document.querySelector('[role="status"]')?.textContent || "").trim());

try {
  await page.goto(BASE, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(4000);

  // 前置：全新 context 未登录（auth GET data:null），起播让播放条心形出现
  const authState = await page.evaluate(async () => (await fetch("/api/auth")).json());
  check("前置-未登录态", authState?.data === null, `auth.data=${JSON.stringify(authState?.data)}`);

  const input = visible('input[aria-label="搜索歌曲、歌手或专辑"]');
  await input.click();
  await input.fill("海阔天空");
  await page.waitForTimeout(300);
  await input.press("Enter");
  await page.waitForTimeout(9000);
  await visible("li.cursor-pointer").click();

  let progress = -1;
  for (let i = 0; i < 8 && progress <= 0; i++) {
    await page.waitForTimeout(i === 0 ? 7000 : 4000);
    progress = await page.evaluate(() => {
      const s = document.querySelector('[role="slider"][aria-label="播放进度"]');
      return s ? Number(s.getAttribute("aria-valuenow")) : -1;
    });
  }
  check("前置-起播", progress > 0, `progress=${progress}s`);

  // 核心断言：未登录点心形 → toast「需要登录」+ AuthModal 弹出，且不是「未知错误」
  const heart = visible('footer button[aria-label="收藏"]');
  await heart.click();
  await page.waitForTimeout(1200);
  const toast = await toastText();
  check("toast 引导登录而非未知错误", /需要登录/.test(toast) && !/未知错误/.test(toast), `toast「${toast}」`);

  const modalTitle = await page
    .evaluate(() => [...document.querySelectorAll("h3")].map((h) => h.textContent?.trim()).join("|"));
  check("登录弹窗自动拉起", /账号登录|创建新账号/.test(modalTitle), `h3=[${modalTitle}]`);
  await page.screenshot({ path: `quality-verification/verify/shots/${TAG}-unfav-guide.png` }).catch(() => {});

  check("零 JS 异常", errors.length === 0, errors.slice(0, 2).join(" || "));
} catch (e) {
  check("脚本级", false, String(e).slice(0, 160));
}

console.log(out.join("\n"));
const fails = out.filter((l) => l.startsWith("FAIL")).length;
console.log(`\n== ${out.length - fails}/${out.length} ==`);
await browser.close();
process.exit(fails ? 1 : 0);
