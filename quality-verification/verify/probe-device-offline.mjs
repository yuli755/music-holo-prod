/**
 * 真机离线场景探针（CDP 网络模拟）
 * ------------------------------------------------------------------
 * 为什么不用关闭手机 WiFi 测：无线调试的 adb 通道跑在同一张网卡上，
 * 关 WiFi 会把 adb 一起切断（实测踩过）。
 *
 * 改用 CDP 的 Network.emulateNetworkConditions：
 *   1. 在 WebView 内伪造离线（navigator.onLine 会同步变 false）→ 验证离线横幅；
 *   2. 恢复在线 → 验证横幅消失、内容自动刷新；
 *   3. 全程不动设备真实网络，adb 连接保持。
 *
 * 用法：node quality-verification/verify/probe-device-offline.mjs [cdpPort]
 */
const PORT = process.argv[2] || "9222";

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
await send("Network.enable");

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " :: " + detail : ""}`);
};

const snapshot = () =>
  evaluate(`JSON.stringify({
    online: navigator.onLine,
    offlineBanner: (document.body.textContent || '').includes('当前离线'),
    cacheBanner: (document.body.textContent || '').includes('本机缓存'),
    rows: document.querySelectorAll('li').length,
  })`);

console.log("=== 1) 在线基线 ===");
const base = JSON.parse(await snapshot());
check("基线为在线", base.online === true, `online=${base.online}`);
check("无离线横幅", base.offlineBanner === false);
check("页面有内容", base.rows > 0, `rows=${base.rows}`);

console.log("\n=== 2) 模拟离线 ===");
await send("Network.emulateNetworkConditions", {
  offline: true,
  latency: 0,
  downloadThroughput: 0,
  uploadThroughput: 0,
});
await new Promise((r) => setTimeout(r, 2500));
const offline = JSON.parse(await snapshot());
check("navigator.onLine 变 false", offline.online === false, `online=${offline.online}`);
check("出现离线横幅", offline.offlineBanner === true);
check("已加载内容仍可见（不白屏）", offline.rows > 0, `rows=${offline.rows}`);

console.log("\n=== 3) 离线时触发一次搜索（应走缓存或给出可读错误）===");
const offlineSearch = JSON.parse(
  await evaluate(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const input = [...document.querySelectorAll('input')].find((i) => (i.placeholder || '').includes('搜索歌曲'));
    if (!input) return JSON.stringify({ err: 'no-input' });
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '李荣浩');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(300);
    const form = input.closest('form');
    if (form) form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await sleep(6000);
    const body = document.body.textContent || '';
    return JSON.stringify({
      rows: document.querySelectorAll('li').length,
      cacheBanner: body.includes('本机缓存'),
      offlineBanner: body.includes('当前离线'),
      hasRetry: body.includes('重试'),
      fatal: /未知错误/.test(body),
    });
  })()`)
);
check("离线搜索不产生「未知错误」", offlineSearch.fatal === false);
check("离线时给出可见状态", offlineSearch.offlineBanner || offlineSearch.cacheBanner || offlineSearch.rows > 0,
  `offlineBanner=${offlineSearch.offlineBanner} cache=${offlineSearch.cacheBanner} rows=${offlineSearch.rows}`);

console.log("\n=== 4) 恢复在线 ===");
await send("Network.emulateNetworkConditions", {
  offline: false,
  latency: 0,
  downloadThroughput: -1,
  uploadThroughput: -1,
});
await new Promise((r) => setTimeout(r, 3000));
const online = JSON.parse(await snapshot());
check("navigator.onLine 恢复", online.online === true);
check("离线横幅消失", online.offlineBanner === false);

ws.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
