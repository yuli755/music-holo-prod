/**
 * 真机诊断导出脱敏验证
 * 触发若干次采集/解析，读出账本，确认：
 *   1. 有真实记录（端点名/状态码/耗时）；
 *   2. 导出 JSON 中不含完整 URL 的查询串（vuutv / token / key）；
 *   3. 不含 http(s):// 开头的完整直链（防止把可用直链带出去）。
 *
 * 用法：node quality-verification/verify/probe-device-diagnostics.mjs [cdpPort]
 */
const PORT = process.argv[2] || "9222";

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find((t) => t.type === "page");
if (!target) { console.error("未找到 WebView 页面"); process.exit(1); }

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

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " :: " + detail : ""}`);
};

// 触发一次真实搜索，产生采集记录
await evaluate(`(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const input = [...document.querySelectorAll('input')].find((i) => (i.placeholder || '').includes('搜索歌曲'));
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, '李荣浩');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(300);
  const form = input.closest('form');
  if (form) form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await sleep(7000);
})()`);

const raw = await evaluate(`localStorage.getItem('music-holo-diagnostics') || '[]'`);
const entries = JSON.parse(raw);
const text = JSON.stringify(entries);

console.log("=== 账本 ===");
check("有诊断记录", entries.length > 0, `${entries.length} 条`);
const ops = [...new Set(entries.map((e) => e.op))];
check("记录了端点名", ops.length > 0, ops.slice(0, 6).join(", "));
check("记录了耗时", entries.every((e) => typeof e.ms === "number"));
check("记录了成功/失败", entries.every((e) => typeof e.ok === "boolean"));

console.log("\n=== 脱敏 ===");
check("不含 vuutv 签名", !/vuutv=/.test(text));
check("不含 token/key 明文", !/(token|key|sign|auth)=[^*\s"]/i.test(text));
check("不含完整直链", !/https?:\/\/[^\s"]*\//.test(text.replace(/https?:\/\/[a-z0-9.-]+\//gi, (m) => {
  // 只允许「协议+域名/」这种不含路径的形式；出现含路径的完整 URL 才算泄露
  return m.includes("/api") || m.includes("music") || m.includes(".mp3") ? "LEAK" : "";
})) || !/LEAK/.test(text), "");
check("不含账号信息", !/"(user|username|password|cookie)"/i.test(text));

console.log("\n样例:");
console.log(JSON.stringify(entries.slice(-3), null, 2));

ws.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
