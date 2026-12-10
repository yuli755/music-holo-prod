/**
 * 临时诊断：摸清 App 底部导航结构与设置入口，用于修正 B 方向探针的选择器。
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
const evaluate = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};
await send("Runtime.enable");

const out = await evaluate(`
  (() => {
    const navs = [...document.querySelectorAll('nav, footer, [class*="nav"], [class*="Nav"]')].slice(0, 8).map((n) => ({
      tag: n.tagName,
      cls: String(n.className).slice(0, 80),
      buttons: [...n.querySelectorAll('button')].map((b) => ({
        t: (b.textContent || '').trim().slice(0, 12),
        aria: b.getAttribute('aria-label') || '',
        title: b.getAttribute('title') || '',
      })),
    }));
    const allBtns = [...document.querySelectorAll('button')].map((b) => ({
      t: (b.textContent || '').trim().slice(0, 10),
      aria: b.getAttribute('aria-label') || '',
      title: b.getAttribute('title') || '',
    })).filter((x) => x.t || x.aria || x.title).slice(0, 50);
    return JSON.stringify({ navs, allBtns }, null, 1);
  })()
`);
console.log(out);
try { ws.close(); } catch { /* ignore */ }
process.exit(0);
