/**
 * 真机播放验收探针（文件版，避免内联转义问题）
 * 用法：node quality-verification/verify/probe-device-play.mjs [cdpPort] [platformTab] [keyword]
 */
const PORT = process.argv[2] || "9222";
const TAB = process.argv[3] || "";      // 例如 "QQ音乐"
const TITLE = process.argv[4] || "";    // 例如 "老街"

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find((t) => t.type === "page");
if (!target) {
  console.error("未找到 WebView 页面");
  process.exit(1);
}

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
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { resolve: res, reject: rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};
await send("Runtime.enable");

const script = `
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { steps: [] };

  document.body.click();
  await sleep(300);

  if (${JSON.stringify(TAB)}) {
    const tabs = [...document.querySelectorAll('button, a, div[role=button]')]
      .filter((x) => (x.textContent || '').includes(${JSON.stringify(TAB)}) && (x.textContent || '').length < 14);
    if (!tabs.length) return JSON.stringify({ err: 'tab-not-found', tab: ${JSON.stringify(TAB)} });
    tabs[0].click();
    await sleep(6000);
    out.steps.push('tab:' + tabs[0].textContent.trim());
  }

  const rows = [...document.querySelectorAll('li')];
  out.rows = rows.length;
  if (!rows.length) return JSON.stringify({ ...out, err: 'no-rows' });

  const target = (${JSON.stringify(TITLE)} ? rows.find((r) => (r.textContent || '').includes(${JSON.stringify(TITLE)})) : null) || rows[0];
  out.clicked = (target.textContent || '').replace(/\\s+/g, ' ').slice(0, 50);
  target.click();
  await sleep(16000);

  const body = document.body.textContent || '';
  out.crossNotice = /已切换|换源|跨平台/.test(body);
  out.failure = /解析失败|播放失败|无法播放|未能/.test(body);
  out.paused = /继续播放|play/i.test((document.querySelector('[aria-label*=播放]') || {}).ariaLabel || '');
  const elapsed = body.match(/\\d{2}:\\d{2}\\s*\\/\\s*\\d{2}:\\d{2}/g) || [];
  out.progress = elapsed.slice(-1);
  return JSON.stringify(out);
})()
`;
console.log(await evaluate(script));
ws.close();
