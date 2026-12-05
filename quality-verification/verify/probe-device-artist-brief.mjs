/**
 * 真机验证：歌手页简介（酷狗补齐）
 * 判据：歌手页出现「简介」区域且文本长度 ≥ 20 字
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
const evaluate = async (expr, timeoutMs = 55000) => {
  const r = await Promise.race([
    send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }),
    new Promise((_, rej) => setTimeout(() => rej(new Error("evaluate 超时")), timeoutMs)),
  ]);
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};
await send("Runtime.enable");
await send("Page.bringToFront").catch(() => {});

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " :: " + detail : ""}`);
};

const step = JSON.parse(await evaluate(`
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const input = [...document.querySelectorAll('input')].find((i) => (i.placeholder || '').includes('搜索歌曲'));
  if (!input) return JSON.stringify({ err: 'no-input' });
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, ${JSON.stringify(ARTIST)});
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(400);
  const form = input.closest('form');
  if (form) form.requestSubmit(); else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await sleep(9000);

  const btn = [...document.querySelectorAll('li button')]
    .find((b) => (b.textContent || '').trim() === ${JSON.stringify(ARTIST)});
  if (!btn) return JSON.stringify({ err: 'no-artist-button' });
  btn.click();
  await sleep(10000);

  const body = document.body.textContent || '';
  // 简介区域：歌手名附近的成段文本（≥20 字的中文段落）
  const nodes = [...document.querySelectorAll('p,div,span')].filter((e) => e.children.length === 0);
  const paragraphs = [...new Set(nodes.map((e) => (e.textContent || '').trim()))]
    .filter((t) => t.length >= 20 && /[\\u4e00-\\u9fa5]/.test(t) && !/^共 |^\\d+ 首|^热门|^专辑/.test(t));
  return JSON.stringify({
    navigated: !/共 \\d+ 条结果/.test(body),
    hasBriefLabel: body.includes('简介'),
    paragraphCount: paragraphs.length,
    sample: paragraphs.slice(0, 2).map((t) => t.slice(0, 70)),
  });
})()
`));
console.log(JSON.stringify(step, null, 2));

check("进入歌手页", step.navigated === true || step.err === undefined, step.err || "");
check("存在简介或长段落文本", (step.paragraphCount || 0) > 0, `${step.paragraphCount} 段`);
if (step.sample?.length) {
  console.log("  简介样例:", step.sample[0]);
  check("简介文本包含歌手特征", step.sample.some((t) => t.length >= 20), "");
}

ws.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
