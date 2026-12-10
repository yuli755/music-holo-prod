import { pathToFileURL } from "node:url";

const BASE = process.env.BASE || "http://127.0.0.1:3001";
const { chromium } = await import(
  pathToFileURL("quality-verification/verify/node_modules/playwright/index.mjs").href
);

const browser = await chromium.launch({
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
  args: ["--mute-audio", "--no-sandbox"],
});

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1400 }, locale: "zh-CN" });
  const page = await context.newPage();
  await page.request.post(`${BASE}/api/auth`, {
    data: { action: "login", username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD },
  });
  await page.goto(`${BASE}/admin/system`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByTestId("admin-system").waitFor();
  await page.waitForTimeout(500);

  for (const scheme of ["light", "dark"]) {
    await page.evaluate((s) => document.documentElement.setAttribute("data-holo-scheme", s), scheme);
    await page.waitForTimeout(300);

    const report = await page.evaluate(() => {
      const rgb = (value) => {
        const m = value.match(/\d+/g);
        return m ? m.slice(0, 3).map(Number) : null;
      };
      const lum = ([r, g, b]) => {
        const ch = (v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
      };
      const contrast = (a, b) => {
        const l1 = lum(a), l2 = lum(b);
        const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
        return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
      };
      const surface = getComputedStyle(document.querySelector(".holo-card")).backgroundColor;

      // 收集所有渲染出的语义色元素（文字色）与它们承载的文本
      // 背景取「文字元素向上找到的第一个有非透明背景的祖先」——
      // 直接取父元素会拿到透明背景，算出无意义的对比度。
      const effectiveBg = (el) => {
        let node = el;
        while (node && node !== document.documentElement) {
          const bg = getComputedStyle(node).backgroundColor;
          const m = bg.match(/rgba?\(([^)]+)\)/);
          if (m) {
            const parts = m[1].split(",").map((x) => Number(x.trim()));
            const alpha = parts.length > 3 ? parts[3] : 1;
            if (alpha > 0.5) return parts.slice(0, 3);
          }
          node = node.parentElement;
        }
        return [255, 255, 255];
      };
      const colored = [];
      for (const el of document.querySelectorAll('[data-testid="health-distribution"] span, [data-testid="health-endpoints"] span')) {
        const style = el.getAttribute("style") || "";
        if (!style.includes("color:")) continue;
        const computed = getComputedStyle(el).color;
        const bg = effectiveBg(el);
        colored.push({
          text: (el.textContent || "").trim().slice(0, 24),
          color: rgb(computed),
          bg,
          contrast: contrast(rgb(computed), bg),
        });
      }

      // 分布条宽度比例
      const dist = [];
      for (const row of document.querySelectorAll('[data-testid="health-distribution"] > div')) {
        const label = row.querySelector("span")?.textContent?.trim();
        const rate = row.querySelectorAll("span")[1]?.textContent?.trim();
        const segs = [...row.querySelectorAll('span[style*="width"]')].map((s) =>
          s.getAttribute("style").match(/width:\s*([\d.]+)%/)?.[1],
        );
        dist.push({ label, rate, segs });
      }

      // 趋势柱高度
      const trend = [...document.querySelectorAll('[data-testid="health-trend"] span[style*="height"]')].map((s) => ({
        h: s.getAttribute("style").match(/height:\s*([\d.]+)%/)?.[1],
        bg: rgb(getComputedStyle(s).backgroundColor),
      }));

      return { surface, colored, dist, trend };
    });

    console.log(`\n=== ${scheme} 主题 ===`);
    console.log(`卡片底色: ${report.surface}`);
    console.log("语义色文字（文本 / 颜色 / 背景 / 对比度）:");
    for (const c of report.colored) {
      const ok = c.contrast >= 4.5 ? "AA" : c.contrast >= 3 ? "△" : "✗";
      console.log(`  ${JSON.stringify(c.text)}  rgb(${c.color}) on rgb(${c.bg})  ${c.contrast}:1  ${ok}`);
    }
    console.log("分布条（标签 / 成功率 / 分段宽度%）:");
    for (const d of report.dist) console.log(`  ${d.label}  ${d.rate}  segs=[${d.segs.join(", ")}]`);
    console.log("趋势柱（高度% / 颜色）:");
    for (const t of report.trend) console.log(`  h=${t.h}%  rgb(${t.bg})`);
  }
} finally {
  await browser.close();
}
