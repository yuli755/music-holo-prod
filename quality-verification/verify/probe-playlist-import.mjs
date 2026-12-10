/**
 * Web 端「导入网易云歌单」按钮全流程验收
 * ------------------------------------------------------------------
 * 背景（本次核查修复）：旧的 Web 实现直接 fetch 上游网易云接口，
 * 浏览器里必被 CORS 拦下；App 端拿到曲目后也没有保存成本地歌单。
 * 现在统一走同源 /api/music/playlist-import，本探针把按钮流程跑通：
 *   ① 打开我的歌单面板 → 展开「导入网易云歌单」
 *   ② 填入真实 ID → 点「导入」
 *   ③ 断言：成功提示 + 歌单出现在列表 + 曲目数 > 0
 *   ④ 关闭（不删除歌单：本探针使用一次性账号，随账号一起注销）
 * 用法：node quality-verification/verify/probe-playlist-import.mjs [baseUrl]
 */
import { chromium } from "playwright";

const BASE = process.argv[2] || "http://localhost:3001";
const PLAYLIST_ID = "4899821900";
const out = [];
const ok = (name, cond, extra = "") => out.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);

const browser = await chromium.launch({ args: ["--mute-audio"] });
const page = await (await browser.newContext({ viewport: { width: 430, height: 900 }, locale: "zh-CN" })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 120)));

try {
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(3500);

  // 一次性账号：库内已有注册用户，未登录会被 401 拦住
  const uname = "importui_" + Date.now().toString(36);
  const upwd = "ImportUi#2026";
  const reg = await page.evaluate(async (args) => {
    const r = await fetch("/api/auth", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "register", username: args[0], password: args[1] }),
    });
    return { status: r.status, json: await r.json().catch(() => null) };
  }, [uname, upwd]);
  ok("注册一次性验收账号", reg.status === 200 && reg.json?.success === true, `HTTP ${reg.status}`);

  // 进入「个人中心 / 我的歌单」入口（底部导航或顶栏）
  const navMe = page.locator('nav[aria-label="移动端底部导航"] button[aria-label="我的"], nav[aria-label="移动端底部导航"] button[aria-label="个人中心"]').first();
  if (await navMe.count()) await navMe.click().catch(() => {});
  await page.waitForTimeout(1500);

  // 展开「导入网易云歌单」输入区
  const importToggle = page.locator('button:has-text("导入网易云歌单")').first();
  ok("找到「导入网易云歌单」入口", (await importToggle.count()) > 0);
  if (await importToggle.count()) {
    await importToggle.scrollIntoViewIfNeeded().catch(() => {});
    await importToggle.click({ timeout: 10000 }).catch(async () => { await importToggle.click({ force: true }); });
    await page.waitForTimeout(700);

    const input = page.locator('input[placeholder*="歌单 ID"], input[placeholder*="分享链接"]').first();
    ok("导入输入框出现", (await input.count()) > 0);
    if (await input.count()) {
      await input.fill(PLAYLIST_ID);
      const importBtn = page.locator('button:has-text("导入")').last();
      await importBtn.click({ timeout: 10000 });

      // 导入要抓 226 首，给足时间；用结果文案判定而非固定 sleep
      const successShown = await page.waitForFunction(
        () => {
          const t = document.body.innerText || "";
          return /已导入「/.test(t) || /导入中/.test(t) === false && /首/.test(t) && /已导入/.test(t);
        },
        { timeout: 60000 },
      ).then(() => true).catch(() => false);
      ok("显示导入成功提示", successShown, successShown ? "已导入文案出现" : "60s 内未见成功文案");

      // 歌单面板列表应出现刚导入的歌单，且曲目数 > 0
      //（列表可能在折叠区内/需滚动，直接按文案节点查，避免 innerText 受可见性影响）
      await page.waitForTimeout(1500);
      const rowInfo = await page.evaluate(() => {
        const spans = [...document.querySelectorAll("span")];
        const nameSpan = spans.find(s => (s.textContent || "").trim() === "我喜欢的音乐");
        const countSpan = nameSpan?.closest("li")?.querySelector("span:last-of-type");
        return {
          hasName: !!nameSpan,
          liText: nameSpan?.closest("li")?.textContent?.replace(/\s+/g, " ").trim() || "",
          count: countSpan?.textContent?.trim() || "",
        };
      });
      ok("歌单出现在列表且带曲目数", rowInfo.hasName, rowInfo.liText.slice(0, 70));
      const count = Number((rowInfo.liText.match(/(\d+)\s*首/) || [])[1]);
      ok("导入曲目数 > 0", count > 0, `trackCount=${count} (文本=${rowInfo.count})`);
    }
  }

  // 清理：注销一次性账号（级联删除其歌单数据）
  const del = await page.evaluate(async (args) => {
    const r = await fetch("/api/auth", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "deleteAccount", password: args[1] }),
    });
    return r.status;
  }, [uname, upwd]);
  ok("注销一次性账号", del === 200, `HTTP ${del}`);
} catch (error) {
  out.push(`FAIL 探针异常 — ${String(error).slice(0, 140)}`);
} finally {
  ok("无页面级 JS 错误", errors.length === 0, errors.slice(0, 2).join(" | "));
  await browser.close();
  console.log(out.join("\n"));
  const fails = out.filter((l) => l.startsWith("FAIL")).length;
  console.log(`== ${out.length - fails}/${out.length} ==`);
  process.exit(fails ? 1 : 0);
}