import { chromium } from "playwright";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto("http://localhost:3211/?scheme=dark&view=settings", { waitUntil: "domcontentloaded", timeout: 30000 });
await page.waitForTimeout(1500);
const hits = await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll("*")) {
    const t = (el.textContent || "").trim();
    if (!t.includes("音源脚本执行异常")) continue;
    const s = getComputedStyle(el);
    out.push({
      tag: el.tagName,
      cls: (el.className && String(el.className)) || "",
      inlineStyle: (el.getAttribute && el.getAttribute("style")) || "",
      color: s.color,
      bg: s.backgroundColor,
    });
  }
  return out;
});
console.log(JSON.stringify(hits, null, 2));
await browser.close();
