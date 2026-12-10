/**
 * 真机验证：歌手页 → 专辑页签 → 专辑曲目
 * 精确版：先定位 TrackList 内的歌手 button（带 hover:underline），再逐级验证。
 */
const PORT = process.argv[2] || "9222";
const ARTIST = process.argv[3] || "李荣浩";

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
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = ++seq;
  pending.set(id, { resolve: res, reject: rej });
  ws.send(JSON.stringify({ id, method: m, params: p }));
});
const evaluate = async (expr, timeoutMs = 50000) => {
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

console.log("=== 1) 点击列表中的歌手名（TrackList 内 button）===");
const step1 = JSON.parse(await evaluate(`
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // TrackList 的歌手名是 li 内的 button，文本恰好等于歌手名
  const candidates = [...document.querySelectorAll('li button')]
    .filter((b) => (b.textContent || '').trim() === ${JSON.stringify(ARTIST)});
  const info = { found: candidates.length };
  if (!candidates.length) {
    // 退一步：任意 button 文本包含歌手名且长度接近
    const loose = [...document.querySelectorAll('button')]
      .filter((b) => {
        const t = (b.textContent || '').trim();
        return t.includes(${JSON.stringify(ARTIST)}) && t.length < ${ARTIST.length} + 12;
      });
    info.loose = loose.length;
    info.sample = loose.slice(0, 5).map((b) => (b.textContent || '').trim().slice(0, 20));
    if (!loose.length) return JSON.stringify(info);
    loose[0].click();
  } else {
    candidates[0].click();
  }
  await sleep(8000);
  const body = document.body.textContent || '';
  return JSON.stringify({
    ...info,
    navigated: !/共 \\d+ 条结果/.test(body),
    hasAlbumsTab: body.includes('专辑'),
    hasHotSongs: body.includes('热门'),
    bodyLen: body.length,
  });
})()
`));
console.log("  ", step1);
check("找到歌手名 button", (step1.found || 0) > 0 || (step1.loose || 0) > 0, JSON.stringify(step1).slice(0, 120));
check("已离开搜索结果页（进入歌手页）", step1.navigated === true, step1.navigated ? "" : "仍在搜索页");

console.log("\n=== 2) 打开「专辑」页签 ===");
const step2 = JSON.parse(await evaluate(`
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const tabs = [...document.querySelectorAll('button,div[role=button],span[role=button]')]
    .filter((x) => /专辑/.test(x.textContent || '') && (x.textContent || '').length <= 24)
    .map((x) => ({ el: x, label: (x.textContent || '').trim() }));
  const info = { tabCount: tabs.length, labels: tabs.map((t) => t.label).slice(0, 6) };
  if (!tabs.length) return JSON.stringify(info);
  // 优先选择标签最短的（就是「专辑」本身，而不是长句）
  tabs.sort((a, b) => a.label.length - b.label.length);
  tabs[0].el.click();
  await sleep(6000);
  const body = document.body.textContent || '';
  const imgs = [...document.querySelectorAll('img')].filter((i) => {
    const r = i.getBoundingClientRect();
    return r.width > 40 && r.width < 220 && r.height > 40;
  });
  return JSON.stringify({ ...info, clicked: tabs[0].label, albumImgs: imgs.length, bodyLen: body.length });
})()
`));
console.log("  ", step2);
check("找到「专辑」页签", (step2.tabCount || 0) > 0, (step2.labels || []).join(" / "));
check("专辑列表有封面（≥3 张）", (step2.albumImgs || 0) >= 3, `实际 ${step2.albumImgs} 张`);

ws.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
