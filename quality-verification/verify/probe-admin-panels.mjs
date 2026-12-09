/**
 * 管理后台两个面板的浏览器级验证（真实 3001 容器）
 * 目标：操作审计与系统面板在修复后能真正渲染，且捕获所有失败请求与控制台异常。
 */
import { pathToFileURL } from "node:url";

const BASE = process.env.BASE || "http://127.0.0.1:3001";
const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
  console.error("缺少 ADMIN_USERNAME / ADMIN_PASSWORD");
  process.exit(2);
}

const { chromium } = await import(
  pathToFileURL("quality-verification/verify/node_modules/playwright/index.mjs").href
);

const results = [];
const pass = (name) => results.push(`PASS ${name}`);
const fail = (name, detail) => results.push(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);

const browser = await chromium.launch({
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
  args: ["--mute-audio", "--no-sandbox"],
});

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "zh-CN" });
  const page = await context.newPage();
  page.setDefaultTimeout(25000);

  const failures = [];
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") pageErrors.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });

  // 管理员登录（真实会话 Cookie）
  const login = await page.request.post(`${BASE}/api/auth`, {
    data: { action: "login", username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
  });
  const loginJson = await login.json().catch(() => null);
  if (!loginJson?.success) {
    fail("管理员登录", loginJson?.error || `HTTP ${login.status()}`);
    throw new Error("登录失败，终止验证");
  }
  pass("管理员登录成功");

  // 1) 操作审计页
  await page.goto(`${BASE}/admin/audit`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByTestId("admin-audit-table").waitFor();
  const auditText = await page.getByTestId("admin-audit-table").innerText();
  const auditPanel = await page.locator("section.holo-card").first().innerText();
  (auditText.includes("操作者") && /共 \d+ 条/.test(auditPanel)) ? pass("操作审计页渲染列表与统计") : fail("操作审计页渲染", auditPanel.slice(0, 120));

  // 2) 系统面板
  await page.goto(`${BASE}/admin/system`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByTestId("admin-system").waitFor();
  const systemText = await page.getByTestId("admin-system").innerText();
  systemText.includes("数据库") && /\d+ms|\d+ 个账号/.test(systemText) ? pass("系统面板渲染统计卡片") : fail("系统面板渲染", systemText.slice(0, 120));
  systemText.includes("健康趋势") ? pass("系统面板渲染健康趋势区块") : fail("系统面板健康趋势", systemText.slice(0, 200));
  systemText.includes("熔断状态") ? pass("系统面板渲染熔断状态区块") : fail("系统面板熔断状态", systemText.slice(0, 200));
  !systemText.includes("系统面板加载失败") && !systemText.includes("HTTP 500") ? pass("系统面板无错误提示") : fail("系统面板仍显示错误", systemText.slice(0, 200));

  // 2.1) 可视化元素确实渲染成了图形（不只是标题还在）
  for (const id of ["health-distribution", "health-trend", "health-circuits", "health-endpoints"]) {
    const count = await page.getByTestId(id).count();
    count === 1 ? pass(`可视化区块 ${id} 已渲染`) : fail(`可视化区块 ${id} 缺失`, `count=${count}`);
  }

  // 2.2) 分布条 / 趋势柱用真实 DOM 表达比例，不是纯文字
  const distBars = await page.locator('[data-testid="health-distribution"] span[style*="width"]').count();
  distBars > 0 ? pass("分布条渲染了比例条", `bars=${distBars}`) : fail("分布条未渲染比例条");

  const trendBars = await page.locator('[data-testid="health-trend"] span[style*="height"]').count();
  trendBars > 0 ? pass("趋势图渲染了柱状条", `bars=${trendBars}`) : fail("趋势图未渲染柱状条");

  // 2.3) 趋势图 7/30 天切换可用
  const trendPanel = page.locator('[data-testid="health-trend"]');
  const switchButtons = trendPanel.getByRole("button");
  const switchCount = await switchButtons.count();
  switchCount >= 2 ? pass("趋势图提供 7/30 天切换", `buttons=${switchCount}`) : fail("趋势图缺少时间窗口切换", `buttons=${switchCount}`);
  if (switchCount >= 2) {
    await switchButtons.nth(1).click();
    await page.waitForTimeout(200);
    const pressed = await switchButtons.nth(1).getAttribute("aria-pressed");
    pressed === "true" ? pass("切换到 30 天生效") : fail("30 天切换未生效", `aria-pressed=${pressed}`);
  }

  // 2.4) 语义色走 CSS 变量而非硬编码色值（暗色模式不瞎的关键）
  const semanticColors = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('[data-testid="health-distribution"] span[style*="color"], [data-testid="health-trend"] span[style*="background"]')) {
      const v = el.getAttribute("style") || "";
      const m = v.match(/(?:color|background)\s*:\s*([^;]+)/);
      if (m) out.push(m[1].trim());
    }
    return out.slice(0, 8);
  });
  const allVar = semanticColors.length > 0 && semanticColors.every((c) => c.includes("var(--holo-"));
  allVar ? pass("可视化颜色全部走语义 token", semanticColors.join(" ")) : fail("存在硬编码颜色", semanticColors.join(" "));

  // 2.5) 明暗两主题下都无异常
  for (const scheme of ["dark", "light"]) {
    await page.evaluate((s) => document.documentElement.setAttribute("data-holo-scheme", s), scheme);
    await page.waitForTimeout(250);
    const stillThere = await page.getByTestId("health-trend").count();
    stillThere === 1 ? pass(`${scheme} 主题下可视化仍正常渲染`) : fail(`${scheme} 主题下可视化消失`);
  }
  await page.evaluate(() => document.documentElement.setAttribute("data-holo-scheme", "light"));

  // 3) 无 4xx/5xx 与未捕获异常
  failures.length === 0 ? pass("无失败请求") : fail("存在失败请求", failures.join(" | "));
  pageErrors.length === 0 ? pass("无浏览器控制台异常") : fail("浏览器异常", pageErrors.slice(0, 3).join(" | "));
} catch (error) {
  fail("验证中断", error.message);
  process.exitCode = 1;
} finally {
  await browser.close();
  console.log(results.join("\n"));
}
process.exitCode = results.some((line) => line.startsWith("FAIL")) ? 1 : process.exitCode;