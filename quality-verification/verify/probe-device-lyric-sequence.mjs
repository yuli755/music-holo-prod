/**
 * 临时诊断：回到播放起点，轮询迷你播放条歌词，收集实际显示过的歌词行。
 * 目的：确认 LRC 的制作信息行（曲：/词：/编曲：）是否被当作歌词显示。
 */
const PORT = process.argv[2] || "9222";
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find((t) => t.type === "page");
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
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method: m, params: p }));
  });
const evaluate = async (expr, timeoutMs = 30000) => {
  const r = await Promise.race([
    send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }),
    new Promise((_, rej) => setTimeout(() => rej(new Error("evaluate 超时")), timeoutMs)),
  ]);
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};
await send("Runtime.enable");

const out = await evaluate(`
  (async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const foot = document.querySelector('footer');
    const lyricEl = () => {
      const b = [...(foot?.querySelectorAll('button') || [])].find((x) => (x.getAttribute('title') || '') === '打开歌词播放器');
      return b ? (b.textContent || '').trim() : '';
    };
    // 回到开头
    const seek = [...(foot?.querySelectorAll('button') || [])].find((x) => /进度|seek|拖动/i.test((x.getAttribute('aria-label') || '') + (x.getAttribute('title') || '')));
    const before = lyricEl();
    // 通过键盘左方向键连续回退（每次 5 秒）
    for (let i = 0; i < 12; i++) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      await sleep(160);
    }
    const seen = [];
    for (let i = 0; i < 90; i++) {
      const t = lyricEl();
      if (t && seen[seen.length - 1] !== t) seen.push(t);
      await sleep(400);
    }
    return JSON.stringify({ before, seen });
  })()
`);
console.log(out);
try { ws.close(); } catch { /* ignore */ }
process.exit(0);
