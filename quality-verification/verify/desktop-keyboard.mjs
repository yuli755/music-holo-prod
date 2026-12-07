/**
 * 桌面视口验证：列表行可用键盘播放
 *
 * 背景：桌面行是 `<li tabIndex={0}>`，曾经只绑 onClick —— 键盘用户
 * 能 Tab 到这一行，按 Enter 却毫无反应。现在补了 Enter / Space，
 * 且行内按钮上的按键不会误触播放。
 *
 * 用法：node quality-verification/verify/desktop-keyboard.mjs [baseUrl]
 */
import { chromium } from "playwright";

const BASE = process.argv[2] || "http://localhost:3211";
const out = [];
const ok = (name, cond, extra = "") => out.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
const errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 120)));

await page.goto(BASE, { waitUntil: "networkidle", timeout: 60000 });
await page.waitForTimeout(1200);

const input = page.locator('input[aria-label="搜索歌曲、歌手或专辑"]').locator("visible=true").first();
await input.click();
await input.fill("海阔天空");
await page.waitForTimeout(300);
await input.press("Enter");
await page.waitForTimeout(9000);

// 桌面列表：div.hidden.md:block 内的 ul > li（手机列表的 SwipeRow 是 div）
const rows = page.locator("div.hidden.md\\:block ul > li");
const rowCount = await rows.count();
ok("桌面列表有行", rowCount > 0, `rows=${rowCount}`);

if (rowCount > 0) {
  const row = rows.first();
  const label = (await row.getAttribute("aria-label")) || "";
  const name = label.replace(/^播放\s*/, "");
  ok("行有读屏名称", name.length > 0, label);
  ok("行可被聚焦", (await row.getAttribute("tabindex")) === "0", "tabIndex=0");

  const titleNow = async () =>
    (await page.locator('footer button[title^="展开《"]').first().getAttribute("title").catch(() => "")) || "";
  // 播放要等音源解析完成才更新播放条，固定等待会误判
  const waitTitle = async (pred, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const t = await titleNow();
      if (pred(t)) return t;
      await page.waitForTimeout(300);
    }
    return titleNow();
  };
  const playState = async () =>
    (await page
      .locator('footer button[aria-label="播放"], footer button[aria-label="暂停"], footer button[aria-label="正在解析"]')
      .first()
      .getAttribute("aria-label")
      .catch(() => "")) || "";

  const favBtn = row.locator('button[aria-label="收藏"], button[aria-label="取消收藏"]').first();
  ok("行内有收藏按钮", (await favBtn.count()) > 0);

  /* 顺序很重要：先验证「不播放」，再真正播放。
   * dev 环境的音源解析会失败并自动跳下一首，若先播放，后面所有
   * 「标题没变」的断言都会被自动跳曲污染。 */

  // ① 收藏按钮上按 Enter：只激活按钮，不能开始播放
  const idle = await playState();
  ok("初始未在播放", idle === "播放" && !(await titleNow()), `state=${idle}`);

  await favBtn.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(800);
  ok("按钮上的回车不开始播放", (await playState()) === idle && !(await titleNow()), `state=${await playState()}`);

  // ② 收藏按钮上按 Space：不能被全局「空格 = 播放/暂停」吞掉
  await favBtn.focus();
  await page.keyboard.press("Space");
  await page.waitForTimeout(800);
  ok("按钮上的空格不开始播放", (await playState()) === idle && !(await titleNow()), `state=${await playState()}`);

  // ③ 行本身聚焦 + Enter：应开始播放（播放条出现该曲名）
  await row.focus();
  await page.keyboard.press("Enter");
  const now = await waitTitle((t) => t.includes(name));
  ok("回车开始播放", now.includes(name), `now=${now} want⊃${name}`);

  // ④ 焦点离开控件后，全局空格仍应切换播放/暂停（别把快捷键修没了）
  //    解析中按空格是刻意无效的，先等状态落定再测。
  const settle = async (ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const s = await playState();
      if (s && s !== "正在解析") return s;
      await page.waitForTimeout(300);
    }
    return playState();
  };
  const beforeSpace = await settle();
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null));
  // dev 环境下解析失败/自动跳曲会让状态抖动：给三次机会，任一次翻转即视为快捷键生效
  let afterSpace = beforeSpace;
  for (let attempt = 0; attempt < 3 && afterSpace === beforeSpace; attempt += 1) {
    await page.keyboard.press("Space");
    await page.waitForTimeout(900);
    afterSpace = await playState();
    if (afterSpace === beforeSpace) await page.waitForTimeout(1200);
  }
  ok("焦点不在控件上时空格仍切换播放", afterSpace !== beforeSpace, `${beforeSpace} → ${afterSpace}`);
}

ok("无页面级 JS 错误", errs.length === 0, errs.join(" | "));

console.log(out.join("\n"));
const fails = out.filter((l) => l.startsWith("FAIL")).length;
console.log(`\n== ${out.length - fails}/${out.length} ==`);
await browser.close();
process.exit(fails ? 1 : 0);
