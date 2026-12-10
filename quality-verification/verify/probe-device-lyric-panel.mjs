/**
 * 真机验证：歌词面板是否显示（文件版，避免内联转义）
 * 用法：node quality-verification/verify/probe-device-lyric-panel.mjs [cdpPort]
 */
const PORT = process.argv[2] || "9222";

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find((t) => t.type === "page");
if (!target) { console.error("未找到 WebView"); process.exit(1); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(String(e.data));
  const slot = pending.get(msg.id);
  if (!slot) return;
  pending.delete(msg.id);
  msg.error ? slot.reject(new Error(JSON.stringify(msg.error))) : slot.resolve(msg.result);
});
await new Promise((res, rej) => {
  ws.addEventListener("open", res, { once: true });
  ws.addEventListener("error", rej, { once: true });
});
const send = (m, p = {}) =>
  new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { resolve: res, reject: rej });
    ws.send(JSON.stringify({ id, method: m, params: p }));
  });
const evaluate = async (expr, timeoutMs = 45000) => {
  const r = await Promise.race([
    send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }),
    new Promise((_, rej) => setTimeout(() => rej(new Error("evaluate 超时")), timeoutMs)),
  ]);
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};
await send("Runtime.enable");
await send("Page.enable").catch(() => {});
await send("Page.bringToFront").catch(() => {});

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " :: " + detail : ""}`);
};

console.log("=== 打开播放页 ===");
const opened = JSON.parse(
  await evaluate(`
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const bodyBefore = document.body.textContent || '';
  // 播放器底栏的封面图：底部区域、尺寸较小的那个 img
  const imgs = [...document.querySelectorAll('img')].filter((i) => {
    const r = i.getBoundingClientRect();
    return r.top > window.innerHeight * 0.75 && r.width > 20 && r.width < 120;
  });
  let clicked = false;
  if (imgs.length) {
    const target = imgs[imgs.length - 1].closest('button,div[role=button],a') || imgs[imgs.length - 1];
    target.click();
    await sleep(4500);
    clicked = true;
  }
  const body = document.body.textContent || '';
  return JSON.stringify({
    clicked,
    bodyChanged: body.length !== bodyBefore.length,
    hasArTag: body.includes('[ar:'),
    hasTiTag: body.includes('[ti:'),
    bodyLen: body.length,
  });
})()
`)
);
console.log("  ", opened);
check("能打开播放页", opened.clicked, opened.clicked ? "" : "未找到播放栏封面");

console.log("\n=== 歌词内容检查 ===");
/**
 * 只看播放页区域，不看整页。
 * 整页文本会被导航菜单（发现音乐 / 个人中心 / 平台名…）淹没，
 * 导致采样到的全是菜单项 —— 第一版探针就栽在这里。
 */
const lyricInfo = JSON.parse(
  await evaluate(`
(() => {
  // 播放页特征：包含「正在播放」标签或黑底封面区
  const body = document.body.textContent || '';
  const onPlayerPage = body.includes('正在播放') || body.includes('无损') || body.includes('HQ');
  const nodes = [...document.querySelectorAll('div,span,p')].filter((e) => e.children.length === 0);
  const texts = nodes.map((e) => (e.textContent || '').trim()).filter(Boolean);
  // 导航菜单里的固定项，排除
  const NAV = new Set(['发现音乐','音乐库','个人中心','设置中心','网易云音乐','QQ音乐','酷狗音乐','酷我音乐','咪咕音乐','哔哩哔哩','汽水音乐','开始搜索','试听台','音源','登录','推荐']);
  const lyricLike = [...new Set(texts.filter((t) =>
    t.length >= 4 && t.length <= 40 &&
    /[\\u4e00-\\u9fa5]/.test(t) &&
    !NAV.has(t)
  ))];
  return JSON.stringify({
    onPlayerPage,
    total: texts.length,
    lyricCandidates: lyricLike.length,
    sample: lyricLike.slice(0, 8),
  });
})()
`)
);
console.log("  ", lyricInfo);

check("已进入播放页", lyricInfo.onPlayerPage, lyricInfo.onPlayerPage ? "" : "未识别到播放页");
check("页面存在歌词行（≥3 条非导航中文短文本）", lyricInfo.lyricCandidates >= 3, `实际 ${lyricInfo.lyricCandidates} 条`);
// 歌词页会持续刷新当前行；只要采样里出现多行不同文本即视为有歌词
check("采样包含歌词样式的多行文本", lyricInfo.sample.length >= 3, lyricInfo.sample.slice(0, 4).join(" / "));

ws.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
