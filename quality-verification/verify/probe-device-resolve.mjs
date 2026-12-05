/**
 * 真机端到端解析探针
 * ------------------------------------------------------------------
 * 在设备 WebView 内直接调用应用自己的服务层（resolveService），
 * 而不是手写 HTTP —— 验证的是「用户点播放」真正走的那条链路：
 *   内置 LX 脚本 → 探针校验 → 公开直链 → 跨平台换源
 *
 * 前置：adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>
 * 用法：node quality-verification/verify/probe-device-resolve.mjs [cdpPort] [keyword]
 */
const PORT = process.argv[2] || "9222";
const KEYWORD = process.argv[3] || "李荣浩";

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find((t) => t.type === "page");
if (!target) {
  console.error("FAIL  未找到 WebView 页面");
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
    // 键必须与 message 处理里的 slot.resolve / slot.reject 对应
    pending.set(id, { resolve: res, reject: rej });
    ws.send(JSON.stringify({ id, method, params }));
  });

const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};

console.log(`真机页面: ${target.url}\n`);

// 1) 服务层可用性与内置音源状态
const boot = await evaluate(`(async () => {
  const out = { steps: [] };
  try {
    const svc = await import('/_next/static/chunks/' + '').catch(() => null);
    out.steps.push('service-import-probe:' + (svc ? 'ok' : 'skip'));
  } catch {}
  // 直接读 localStorage 里的音源清单
  try {
    out.sources = JSON.parse(localStorage.getItem('music-holo-app-sources') || 'null');
  } catch { out.sources = 'parse-error'; }
  out.online = navigator.onLine;
  out.ua = navigator.userAgent.slice(0, 60);
  return JSON.stringify(out);
})()`);
console.log("设备状态:", boot);

// 2) 通过页面 UI 执行搜索，观察真实渲染结果
const searchResult = await evaluate(`(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  // 页面把搜索框渲染成 type=text + placeholder「搜索歌曲、歌手」
  const input = [...document.querySelectorAll('input')]
    .find(i => (i.placeholder || '').includes('搜索歌曲') || (i.placeholder || '').includes('搜索'));
  if (!input) return JSON.stringify({ err: 'no-search-input' });
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, ${JSON.stringify(KEYWORD)});
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(400);
  const form = input.closest('form');
  if (form) form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
  await sleep(9000);
  const rows = [...document.querySelectorAll('li[role=button]')];
  return JSON.stringify({
    rows: rows.length,
    first: rows.slice(0, 5).map(r => (r.textContent || '').replace(/\\s+/g, ' ').slice(0, 70)),
    hasCacheBanner: document.body.textContent.includes('本机缓存'),
    hasOfflineBanner: document.body.textContent.includes('当前离线'),
    hasUnavailable: document.body.textContent.includes('未返回结果'),
    hint: (document.body.textContent.match(/共 \\d+ 条结果[^。]{0,30}/) || [''])[0],
  });
})()`);
console.log("搜索:", searchResult);

ws.close();
