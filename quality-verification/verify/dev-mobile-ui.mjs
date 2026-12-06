/**
 * dev 环境验证：① 手机端歌曲行新样式（序号+封面+两行+时长+♥⋮，行高≥56）
 * ② 透明度入口门槛修复（floatingLyric 关 + overlayLyric 开 → 定制卡片仍在）
 */
import { chromium } from "playwright";

const BASE = "http://localhost:3211";
const out = [];
const ok = (name, cond, extra = "") => { out.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 393, height: 828 }, locale: "zh-CN" });
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 100)));

// 预置：页面浮层关 + 跨应用歌词开（复现"透明度不可调"的死角组合）
await page.addInitScript(() => {
  const KEY = "music-holo-settings-v1";
  const cur = JSON.parse(localStorage.getItem(KEY) || "{}");
  localStorage.setItem(KEY, JSON.stringify({
    ...cur,
    floating: { ...(cur.floating || {}), overlayLyric: true, overlayAlpha: 55, wordFlow: true, lyric: false },
    floatingLyric: false,
  }));
});
await page.goto(BASE, { waitUntil: "networkidle", timeout: 60000 });
await page.waitForTimeout(1500);
/* 关键桩：跨应用歌词整块 UI 被 useIsNativeAndroid 挡在浏览器之外，
 * 给它注入原生判定 + 假桥，才能验证 App 内可见的透明度入口链路。 */
await page.evaluate(() => {
  const C = window.Capacitor;
  if (C) {
    C.isNativePlatform = () => true;
    C.getPlatform = () => "android";
    const P = C.Plugins || (C.Plugins = {});
    P.BackgroundAudio = P.BackgroundAudio || {};
    P.BackgroundAudio.overlay = async () => ({ ok: true });
    P.BackgroundAudio.canDrawOverlays = async () => ({ allowed: true });
  }
});

// ① 搜索进列表（存在多个同名输入框：落地页/顶栏/移动端各一个，必须锁定可见的那个）
const input = page.locator('input[aria-label="搜索歌曲、歌手或专辑"]').locator("visible=true").first();
await input.click();
await input.fill("海阔天空");
await page.waitForTimeout(300);
await input.press("Enter");
await page.waitForTimeout(9000);
// 行根节点是 SwipeRow 渲染的 <div>（左滑操作层需要 relative 容器），不是 <li>。
// 旧选择器 ul.md:hidden > li 自 SwipeRow 接入后就恒为 0，这条断言一直是假失败。
const rows = page.locator("ul.md\\:hidden > div");
const n = await rows.count();
ok("移动端列表有行", n > 3, `rows=${n}`);
if (n > 0) {
  const r0 = rows.first();
  const box = await r0.boundingBox();
  ok("行高恢复双行高度", !!box && box.height >= 56 && box.height <= 90, `h=${box && Math.round(box.height)}`);
  ok("行内有封面图", await r0.locator("img").count() >= 1);
  // 行根节点同时含「左侧动作条」和「行本体」：正面按钮只在行本体里数
  const face = r0.locator('div[role="button"]').first();
  const faceBtns = await face.locator("button").count();
  ok("行本体只有 ♥ 和 ⋮ 两个按钮", faceBtns === 2, `btn=${faceBtns}`);
  ok("左滑动作条已就位", (await r0.locator('div[aria-hidden] button').count()) >= 2);
  // P1-a：行内操作按钮触屏最小 44×44（Android 48dp / iOS 44pt 的下限）
  const btnBoxes = await face.locator("button").evaluateAll((els) =>
    els.map((el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })
  );
  const actions = btnBoxes.filter((b) => b.w >= 40);
  ok("行内操作热区 ≥44px", actions.length >= 2 && actions.every((b) => b.w >= 44 && b.h >= 44), JSON.stringify(btnBoxes));
  // P1-b：原生 ID 只在 title 里，不再作为可见文本
  ok("原生 ID 不占可见位", !(await face.innerText()).includes("ID "), (await face.innerText()).slice(0, 40));
  // title 挂在桌面行上（移动行只显示「歌手 · 专辑」，本就没有 ID），
  // 桌面行在窄视口下是 display:none，但仍在 DOM 中，可直接按属性查。
  ok("原生 ID 保留在 title", (await page.locator('[title^="平台原生 ID"]').count()) >= 1);
  const faceText = await face.innerText();
  ok("有序号", /[0-9]{2}/.test(faceText.slice(0, 8)), JSON.stringify(faceText.slice(0, 8)));
  ok("歌名+副行两行文案", faceText.split("\n").filter(Boolean).length >= 2);
}

// ② 设置：歌词页里定制卡片必须在（旧代码此时整块消失）
// 打开设置：移动端底导航按钮是图标（aria-label="设置"）
const navSettings = page.locator('nav[aria-label="移动端底部导航"] [aria-label="设置"]');
let opened = (await navSettings.count()) > 0;
if (opened) await navSettings.first().click();
await page.waitForTimeout(900);
// 切到「歌词」分区（分区条可能是横向滚动，先滚进视口）
const lyrTab = page.locator('button:has-text("歌词")').first();
if (await lyrTab.count()) {
  await lyrTab.scrollIntoViewIfNeeded().catch(() => {});
  await lyrTab.click({ timeout: 8000 }).catch(async () => { await lyrTab.click({ force: true }); });
  await page.waitForTimeout(600);
}
const card = page.locator('text=悬浮歌词高级定制').first();
const cardVisible = (await page.locator('text=悬浮歌词高级定制').count()) > 0;
ok("跨应用开启+页面浮层关闭时定制卡片可见", cardVisible);
if (cardVisible) {
  await card.scrollIntoViewIfNeeded().catch(() => {});
  await card.click({ timeout: 8000 }).catch(async () => { await card.click({ force: true }); });
  await page.waitForTimeout(500);
  const alpha = page.locator('input[aria-label="桌面小窗不透明度"]');
  ok("不透明度滑块存在且值=55", (await alpha.count()) > 0 && (await alpha.first().inputValue()) === "55");
  // 本轮新增：文案要教用户"小窗上也能改"（可发现性改造的网页侧承诺）
  const hintText = await page.evaluate(() => document.body.innerText);
  ok("透明度文案提到小窗面板同款滑块", hintText.includes("小窗工具条") && hintText.includes("拖完这里会跟着动"));
  ok("样式说明提到点一下出工具条+自动演示", hintText.includes("点一下出工具条") && hintText.includes("自动演示"));
  ok("播放控制文案提到轻点浮现含⚙", hintText.includes("轻点小窗也会浮现"));
}
ok("无页面级 JS 错误", errs.length === 0, errs.slice(0, 2).join(" | "));

await page.screenshot({ path: "quality-verification/verify/dev-mobile-list.png", fullPage: false });
console.log(out.join("\n"));
const fails = out.filter((l) => l.startsWith("FAIL")).length;
console.log(`== ${out.length - fails}/${out.length} ==`);
await browser.close();
process.exit(fails ? 1 : 0);
