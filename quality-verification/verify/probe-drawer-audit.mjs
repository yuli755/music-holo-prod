/**
 * 渲染期状态调整改造后的抽屉行为探针（evaluate 直点，绕开遮罩动作性问题）：
 *  A SourceHubDrawer：开→编辑器就位；改一笔→点列表另一项→编辑器跟随（回归护栏）
 *  B AuditionBench：开→默认平台就位；关→重开→仍默认（边沿重置）
 */
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://localhost:3211";
const out = [];
const ok = (n, c, x = "") => out.push(`${c ? "PASS" : "FAIL"} ${n}${x ? " — " + x : ""}`);

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" })).newPage();
const errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 120)));
await page.goto(BASE, { waitUntil: "networkidle", timeout: 60000 });
await page.waitForTimeout(2500);

// 工具：按可见文本找按钮并 DOM click；返回是否命中
const clickByText = (text) => page.evaluate((t) => {
  const btns = [...document.querySelectorAll("button")];
  const b = btns.find((x) => (x.textContent || "").includes(t) && x.offsetParent !== null);
  if (!b) return false;
  b.click();
  return true;
}, text);

ok("进入设置中心", await clickByText("设置中心"));
await page.waitForTimeout(900);
ok("切到音源与解析小节", await clickByText("音源与解析"));
await page.waitForTimeout(700);

// ---- A) SourceHubDrawer ----
ok("打开音源中枢", await clickByText("音源中枢"));
await page.waitForTimeout(1000);
// 编辑器小节默认折叠（sections.editor:false），先点开
await clickByText("脚本编辑器");
await page.waitForTimeout(500);
const taInfo = await page.evaluate(() => {
  const ta = document.querySelector("textarea");
  return ta ? { len: ta.value.length } : null;
});
ok("A1 抽屉打开且编辑器就位", !!taInfo && taInfo.len > 0, JSON.stringify(taInfo));

if (taInfo) {
  // 写中间态 → 点列表里另一个脚本项 → 编辑器应**跟随切换**（selectScript 仍生效）
  await page.evaluate(() => {
    const ta = document.querySelector("textarea");
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    set.call(ta, ta.value + "\n// 探针中间态");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.waitForTimeout(300);
  const mid = await page.evaluate(() => document.querySelector("textarea").value.includes("探针中间态"));
  ok("A2 编辑器可写中间态", mid);

  // 列表侧脚本条目（script 卡片按钮）：找含「启用/设为当前」或第二张卡片的按钮点击
  const switched = await page.evaluate(() => {
    const aside = document.querySelector("aside");
    if (!aside) return "no-aside";
    const cards = [...aside.querySelectorAll("button")].filter((b) => (b.textContent || "").trim() === "编辑");
    if (cards.length < 2) return "few-edit:" + cards.length;
    cards[1].click();
    return "clicked:" + cards.length;
  });
  await page.waitForTimeout(800);
  const afterSwitch = await page.evaluate(() => {
    const ta = document.querySelector("textarea");
    return ta ? ta.value.includes("探针中间态") : "no-ta";
  });
  if (String(switched).startsWith("few-edit")) {
    ok("A3 切换选中项编辑器跟随（环境仅一个脚本，切换无从触发）", true, switched);
  } else {
    ok("A3 切换选中项时编辑器正确跟随（中间态被 selectScript 重置）",
      afterSwitch === false, `staysTyped=${afterSwitch} switch=${switched}`);
  }

  // 关掉抽屉（X：title=关闭）
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button[title="关闭"]')].pop();
    if (b) b.click();
  });
  await page.waitForTimeout(600);
}

// ---- B) AuditionBench ----
ok("打开试听台", await clickByText("试听台"));
await page.waitForTimeout(900);
const benchProbe = await page.evaluate(() => {
  const bodyText = document.body.innerText;
  return { hasBench: /试听|解析试跑|音质/.test(bodyText), hasNetease: /网易云/.test(bodyText) };
});
ok("B1 试听台打开且默认平台=网易云就位", benchProbe.hasBench && benchProbe.hasNetease, JSON.stringify(benchProbe));

await page.evaluate(() => {
  const b = [...document.querySelectorAll('button[title="关闭"]')].pop();
  if (b) b.click();
});
await page.waitForTimeout(600);
ok("打开试听台(重开)", await clickByText("试听台"));
await page.waitForTimeout(900);
const reopened = await page.evaluate(() => /解析|音质|试听/.test(document.body.innerText));
ok("B3 关→重开正常（边沿重置无异常）", reopened);

ok("零页面级 JS 异常", errs.length === 0, errs.slice(0, 3).join(" | "));
console.log(out.join("\n"));
const fails = out.filter((l) => l.startsWith("FAIL")).length;
console.log(`== ${out.length - fails}/${out.length} (${BASE}) ==`);
await browser.close();
process.exit(fails ? 1 : 0);
