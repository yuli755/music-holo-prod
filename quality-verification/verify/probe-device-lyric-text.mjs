/**
 * 真机验证：播放页「正在播放」下方当前歌词行
 * 这是跨平台歌词是否真的生效的最直接证据。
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
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = ++seq;
  pending.set(id, { resolve: res, reject: rej });
  ws.send(JSON.stringify({ id, method: m, params: p }));
});
const evaluate = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};
await send("Runtime.enable");
await send("Page.bringToFront").catch(() => {});

const out = JSON.parse(await evaluate(`
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // 「正在播放」标签的父容器里，标签之后的那段文本就是当前歌词
  const nodes = [...document.querySelectorAll('div,span,p')].filter((e) => e.children.length === 0);
  const label = nodes.find((e) => (e.textContent || '').trim() === '正在播放');
  let lyricLine = '';
  if (label) {
    const box = label.parentElement;
    const siblings = box ? [...box.querySelectorAll('div,span,p')].map((e) => (e.textContent || '').trim()).filter(Boolean) : [];
    lyricLine = siblings.find((t) => t !== '正在播放') || '';
  }
  // 采样两次，看歌词是否随时间推进（证明是真实歌词而非静态文本）
  await sleep(4000);
  const after = JSON.parse(await (async () => {
    const ns = [...document.querySelectorAll('div,span,p')].filter((e) => e.children.length === 0);
    const lb = ns.find((e) => (e.textContent || '').trim() === '正在播放');
    if (!lb || !lb.parentElement) return JSON.stringify({ line: '' });
    const sib = [...lb.parentElement.querySelectorAll('div,span,p')].map((e) => (e.textContent || '').trim()).filter(Boolean);
    return JSON.stringify({ line: sib.find((t) => t !== '正在播放') || '' });
  })());
  return JSON.stringify({ lyricLine, afterLine: after.line });
})()
`));

console.log(JSON.stringify(out, null, 2));
const ok = out.lyricLine && out.lyricLine.length >= 2;
console.log(ok ? `PASS  检测到当前歌词行：「${out.lyricLine}」` : "FAIL  未检测到歌词行");
if (out.afterLine && out.afterLine !== out.lyricLine) {
  console.log(`PASS  歌词随时间推进：「${out.lyricLine}」→「${out.afterLine}」（证明是真实滚动歌词）`);
}
ws.close();
process.exit(ok ? 0 : 1);
