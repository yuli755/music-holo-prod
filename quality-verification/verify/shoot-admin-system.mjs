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
  await page.waitForTimeout(600);
  for (const scheme of ["light", "dark"]) {
    await page.evaluate((s) => document.documentElement.setAttribute("data-holo-scheme", s), scheme);
    await page.waitForTimeout(400);
    await page.getByTestId("admin-system").screenshot({ path: `artifacts/admin-system-${scheme}.png` });
    console.log(`shot: artifacts/admin-system-${scheme}.png`);
  }
} finally {
  await browser.close();
}
