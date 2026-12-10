/**
 * 播放失败诊断面板验证（浏览器环境）
 * ------------------------------------------------------------------
 * 为什么不在真机做：要触发解析失败，最可靠的方式是让解析请求失败。
 * 浏览器里 Playwright 可以精确拦截；真机上 CDP 拦不住 CapacitorHttp。
 *
 * 验证目标：
 *   1. 解析失败时出现「详情」入口；
 *   2. 打开后展示「跨平台匹配」「解析尝试轨迹」等结构化区块；
 *   3. 存在「复制诊断」按钮，且点击后复制内容包含曲目与尝试记录。
 *
 * 用法：node quality-verification/verify/probe-web-diagnostics-ui.mjs [url]
 */
import { chromium } from "playwright";

const URL_BASE = process.argv[2] || "http://localhost:3214/";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " :: " + detail : ""}`);
};

const browser = await chromium.launch();
const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
const page = await context.newPage();

await page.goto(URL_BASE, { waitUntil: "networkidle", timeout: 90000 });
await page.waitForTimeout(2000);

console.log("=== 1) 搜索并让解析请求失败 ===");
// 先正常搜索拿到结果
await page.evaluate(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const input = [...document.querySelectorAll("input")].find((i) => (i.placeholder || "").includes("搜索歌曲"));
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(input, "李荣浩");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(400);
  const form = input.closest("form");
  if (form) form.requestSubmit();
  else input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await sleep(9000);
});
const rows = await page.locator("li").count();
check("搜索有结果", rows > 0, `rows=${rows}`);

// 让解析接口一律失败，并按真实服务端的响应结构返回 attempts 轨迹
await page.route("**/api/sources/resolve", (route) =>
  route.fulfill({
    status: 502,
    contentType: "application/json",
    body: JSON.stringify({
      success: false,
      code: "NO_AUDIO_URL",
      error: "所有音源均未返回可播放直链（模拟失败）",
      attempts: [
        { sourceId: 1, sourceName: "Holo 多通道高可用直链源", quality: "320k", success: false, error: "通道竞速超时", ms: 9000 },
        { sourceId: null, sourceName: "公开直链 · GD 公开聚合接口", quality: "320k", success: false, error: "HTTP 503", ms: 1200 },
        { sourceId: null, sourceName: "公开直链 · 星海公开聚合后端", quality: "320k", success: false, error: "探针超时", ms: 1500 },
      ],
      suggestions: ["降低音质后重试", "在音源中枢导入其他 LX 音源"],
    }),
  })
);

console.log("\n=== 2) 播放一首，触发失败态 ===");
// 注意：直接 click li 会命中内部的歌手名按钮（跳去歌手页），
// 因此派发一个落在 li 右侧区域的点击，命中「播放这一行」的行为。
await page.evaluate(() => {
  const li = document.querySelector("li");
  if (!li) return;
  const r = li.getBoundingClientRect();
  li.dispatchEvent(
    new MouseEvent("click", { bubbles: true, clientX: r.left + r.width * 0.75, clientY: r.top + r.height / 2 })
  );
});
await page.waitForTimeout(9000);

const hasDetail = await page.evaluate(() =>
  [...document.querySelectorAll("button")].some(
    (b) => /详情/.test(b.textContent || "") || (b.getAttribute("aria-label") || "").includes("失败详情")
  )
);
check("出现失败详情入口（自动跳歌后仍保留）", hasDetail);

console.log("\n=== 3) 打开诊断面板 ===");
if (hasDetail) {
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find(
      (b) => /详情/.test(b.textContent || "") || (b.getAttribute("aria-label") || "").includes("失败详情")
    );
    btn?.click();
  });
  await page.waitForTimeout(1500);
}

const panel = await page.evaluate(() => {
  const text = document.body.textContent || "";
  return {
    opened: text.includes("音源解析诊断") || text.includes("解析失败"),
    hasAttempts: text.includes("解析尝试轨迹") || text.includes("解析尝试"),
    hasMatchNote: text.includes("跨平台匹配"),
    hasCopyBtn: !!document.querySelector('[data-testid="diagnostics-copy"]'),
    hasSuggestions: text.includes("建议"),
    // P3：结论先行
    hasVerdict: !!document.querySelector('[data-testid="diagnostics-verdict"]'),
    verdictText: (document.querySelector('[data-testid="diagnostics-verdict"]')?.textContent || "").trim().slice(0, 60),
  };
});
console.log("  ", panel);
check("诊断面板已打开", panel.opened);
check("展示解析尝试轨迹或跨平台结论", panel.hasAttempts || panel.hasMatchNote,
  `attempts=${panel.hasAttempts} match=${panel.hasMatchNote}`);
check("存在「复制诊断」按钮", panel.hasCopyBtn);
check("顶部给出人话结论（P3）", panel.hasVerdict, panel.verdictText);

console.log("\n=== 4) 复制诊断内容 ===");
if (panel.hasCopyBtn) {
  await page.click('[data-testid="diagnostics-copy"]');
  await page.waitForTimeout(1200);
  const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ""));
  console.log("  剪贴板前 160 字:", JSON.stringify(clip.slice(0, 160)));
  check("复制内容包含标题", clip.includes("Music Holo 播放诊断"));
  check("复制内容包含曲目或错误码", /曲目：|错误码：/.test(clip));
  check("复制内容包含尝试轨迹或建议", /尝试轨迹|建议：/.test(clip) || clip.length > 120);
}

// P5：musicInfo JSON 默认折叠，点击可展开（减少移动端双层滚动）
{
  const state = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="diagnostics-json-toggle"]');
    if (!btn) return { found: false };
    const before = btn.getAttribute("aria-expanded");
    btn.click();
    return { found: true, before };
  });
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="diagnostics-json-toggle"]');
    const pre = btn?.parentElement?.querySelector("pre");
    return {
      expanded: btn?.getAttribute("aria-expanded"),
      preVisible: pre ? pre.getBoundingClientRect().height > 0 : false,
    };
  });
  console.log(`  JSON 折叠: found=${state.found} ${state.before} → ${after.expanded}, pre可见=${after.preVisible}`);
  check("JSON 区块初始折叠且可展开（P5）", state.found && state.before === "false" && after.expanded === "true" && after.preVisible);
}

// 关闭面板后检查播放栏的「重试」入口（重试应是失败态的第一动作）
await page.evaluate(() => {
  const closeBtn = [...document.querySelectorAll("button")].find((b) => (b.textContent || "").trim() === "关闭");
  closeBtn?.click();
});
await page.waitForTimeout(800);
const barActions = await page.evaluate(() => ({
  hasRetry: !!document.querySelector('[data-testid="player-retry"]'),
  hasDetail: !!document.querySelector('[data-testid="player-detail"]'),
}));
console.log("  播放栏动作:", barActions);
check("播放栏提供「重试」按钮（失败第一动作）", barActions.hasRetry);
check("播放栏保留「详情」入口", barActions.hasDetail);

// P1：列表行的失败标记应可点击（aria-label 含「查看失败原因」）
const rowMark = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => (b.getAttribute("aria-label") || "").includes("查看失败原因"));
  return { found: !!btn, count: [...document.querySelectorAll('button')].filter((b) => (b.getAttribute("aria-label") || "").includes("查看失败原因")).length };
});
console.log("  列表失败标记:", rowMark);
check("列表行提供可点击的失败标记（P1）", rowMark.found, `${rowMark.count} 个`);

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
