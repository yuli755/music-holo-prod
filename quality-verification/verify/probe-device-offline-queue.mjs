/**
 * 真机断网队列长测（v3）
 * ------------------------------------------------------------------
 * v1/v2 的教训：
 *   - v1 用「页面尾部文本」判断跳歌 → 播放进度每秒在变，断言必然失败；
 *   - v2 发现 **CDP 断网只影响 fetch/XHR，不影响原生 ExoPlayer**：
 *     音频流由原生层直接拉取，断网后仍能继续播放，因此不会触发解析失败。
 *     要真正测试「解析失败是否连跳」，必须在断网后**强制一次新解析**。
 *
 * v3 做法：
 *   1. 断网；
 *   2. 清空端侧解析缓存（否则会命中缓存，不需要网络）；
 *   3. 点一首从未播放过的歌 → 必然触发解析；
 *   4. 用「总时长」而非「当前进度」判断是否换歌
 *      （进度每 5 秒必变，总时长变了才说明换了曲目）。
 *
 * 用法：node quality-verification/verify/probe-device-offline-queue.mjs [cdpPort]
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
/**
 * 带超时的 evaluate。
 * 应用切到后台时 WebView 会被冻结，CDP 的 evaluate 可能永不返回；
 * 没有超时保护的话整个探针会挂死（实测踩过）。
 */
const evaluate = async (expression, timeoutMs = 30000) => {
  const r = await Promise.race([
    send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }),
    new Promise((_, rej) => setTimeout(() => rej(new Error(`evaluate 超时（${timeoutMs}ms），页面可能被冻结`)), timeoutMs)),
  ]);
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};
await send("Runtime.enable");
await send("Network.enable");

// 应用在前台才不会被 WebView 冻结（后台时 evaluate 会挂起）
await send("Page.enable").catch(() => {});
await send("Page.bringToFront").catch(() => {});

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " :: " + detail : ""}`);
};

/**
 * 读当前播放状态。
 * total = 进度文本的「总时长」部分 —— 换歌时它必然变化，
 * 而当前进度每 5 秒变一次，不能用来判断是否跳歌。
 */
const readPlayer = () =>
  evaluate(`(() => {
    const body = document.body.textContent || '';
    const m = (body.match(/(\\d{2}:\\d{2})\\s*\\/\\s*(\\d{2}:\\d{2})/g) || []).slice(-1)[0] || '';
    const parts = m.split('/').map((s) => s.trim());
    return JSON.stringify({
      current: parts[0] || '',
      total: parts[1] || '',
      offlineBanner: body.includes('当前离线'),
      globalHint: /网络或解析通道暂时不可用|已暂停自动切换|请检查网络/.test(body),
      toast: (body.match(/(已自动跳过|解析失败|暂无可用|切换音源|无法获取)[^\\n。]{0,24}/g) || []).slice(-3),
    });
  })()`);

console.log("=== 0) 在线预备：搜索并播放一首，建立多首队列 ===");
await send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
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
  const playAll = [...document.querySelectorAll('button')].find((b) => /播放全部/.test(b.textContent || ''));
  if (playAll) playAll.click(); else { const rows = [...document.querySelectorAll('li')]; if (rows[0]) rows[0].click(); }
  await sleep(10000);
})()`);
const start = JSON.parse(await readPlayer());
console.log("起播:", start.current, "/", start.total);
check("已建立播放（有进度文本）", !!start.total);

console.log("\n=== 1) 模拟断网 + 清空解析缓存 ===");
await send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
await evaluate(`(() => {
  // 清掉端侧解析缓存，确保下一首必须真正走网络
  localStorage.removeItem('music-holo-resolve-cache');
  return Object.keys(localStorage).join(',');
})()`);
await new Promise((r) => setTimeout(r, 2000));
const offlineState = JSON.parse(await readPlayer());
check("进入离线状态（横幅出现）", offlineState.offlineBanner === true);

console.log("\n=== 2) 点一首未播放过的歌，强制解析 ===");
await evaluate(`(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // 从搜索结果中挑靠后的一首（前面的已进队列/已解析）
  const rows = [...document.querySelectorAll('li')];
  const target = rows[Math.min(9, rows.length - 1)] || rows[0];
  if (target) target.click();
  await sleep(1500);
})()`);

// 观察 30 秒：全局故障应停在 1 首，而不是连续跳过整个队列
const observed = [];
for (let i = 0; i < 6; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const s = JSON.parse(await readPlayer());
  observed.push(s);
  console.log(`  t+${(i + 1) * 5}s | ${s.current || "-"}/${s.total || "-"} | hint=${s.globalHint} | toast=${(s.toast || []).join(",") || "-"}`);
}

const hints = observed.filter((s) => s.globalHint).length;
const toasts = observed.flatMap((s) => s.toast || []);
const skipped = toasts.filter((t) => /已自动跳过/.test(t)).length;

check("断网期间持续显示离线横幅", observed.every((s) => s.offlineBanner));
check(
  "出现可读的故障提示",
  hints > 0 || toasts.some((t) => /解析失败|无法获取|请检查网络|暂时不可用/.test(t)),
  `hint=${hints} toasts=${toasts.slice(0, 3).join(" / ") || "无"}`
);
check("未连续自动跳歌（≤ 2 次）", skipped <= 2, `实际 ${skipped} 次`);
// 换歌会让「总时长」变化；仅进度变化是正常播放
const totals = new Set(observed.map((s) => s.total).filter(Boolean));
check("播放器未在整个队列上乱跳（总时长稳定）", totals.size <= 2, `观察到 ${totals.size} 种总时长: ${[...totals].join(", ")}`);

console.log("\n=== 3) 恢复在线 ===");
await send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
await new Promise((r) => setTimeout(r, 4000));
const recovered = JSON.parse(await readPlayer());
check("恢复正常", recovered.offlineBanner === false);

ws.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
