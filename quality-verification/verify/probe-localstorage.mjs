import { chromium } from "playwright";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 393, height: 828 }, locale: "zh-CN" });
const page = await ctx.newPage();
await page.addInitScript(() => {
  const KEY = "music-holo-settings-v1";
  const cur = JSON.parse(localStorage.getItem(KEY) || "{}");
  localStorage.setItem(KEY, JSON.stringify({ ...cur, floating: { ...(cur.floating || {}), overlayLyric: true, overlayAlpha: 55, wordFlow: true } }));
});
await page.goto("http://localhost:3211", { waitUntil: "networkidle", timeout: 60000 });
await page.waitForTimeout(2500);
const dump = await page.evaluate(() => {
  const KEY = "music-holo-settings-v1";
  const raw = localStorage.getItem(KEY);
  return { raw: raw ? raw.slice(0, 260) : null };
});
console.log("LS:", JSON.stringify(dump));
await browser.close();
