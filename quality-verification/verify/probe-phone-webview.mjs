// 真机 WebView 验收：通过 adb forward 的 CDP 端口直连手机上的页面，跑真实交互断言。
// 前置：adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>
// 用法：node quality-verification/verify/probe-phone-webview.mjs   （CDP_PORT 可选，默认 9222）
const PORT = process.env.CDP_PORT || "9222";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " :: " + detail : ""}`);
};

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find((t) => t.type === "page");
if (!target) {
  console.error("FAIL  未找到真机 WebView 页面（先 adb forward tcp:9222 ...）");
  process.exit(1);
}
console.log(`真机页面: ${target.url}\n`);

const ws = new WebSocket(target.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(String(event.data));
  const slot = pending.get(msg.id);
  if (!slot) return;
  pending.delete(msg.id);
  if (msg.error) slot.reject(new Error(JSON.stringify(msg.error)));
  else slot.resolve(msg.result);
});
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) =>
  (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 1 页面加载与水合 */
const boot = JSON.parse(
  await evaluate(`JSON.stringify({
    title: document.title,
    ready: document.readyState,
    fiber: Object.keys(document.querySelector("main") || {}).filter(k => k.startsWith("__react")).length,
    len: (document.body.innerText || "").length,
    nav: [...document.querySelectorAll("nav a, nav button")].length,
  })`),
);
check("真机页面加载并水合", boot.fiber > 0 && boot.len > 500, `title=${boot.title} ready=${boot.ready} fiber=${boot.fiber} 文本=${boot.len}`);

/* 2 同源 API 探活（证明容器+DB 链路通） */
const health = JSON.parse(
  await evaluate(`(async () => { const r = await fetch("/api/health", { cache: "no-store" }); return JSON.stringify({ s: r.status, b: await r.text() }); })()`),
);
check("真机同源 API 探活", health.s === 200 && health.b.includes('"ok":true'), `${health.s} ${health.b}`);

/* 3 真实搜索交互（走 React 受控输入，触发真实 onChange） */
const typed = await evaluate(`(() => {
  const i = document.querySelector('input[aria-label="搜索歌曲、歌手或专辑"]');
  if (!i) return "NO_INPUT";
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  setter.call(i, "海阔天空");
  i.dispatchEvent(new Event("input", { bubbles: true }));
  i.focus();
  i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
  return "OK";
})()`);
check("真机搜索框可输入并回车", typed === "OK", typed);
await sleep(9000);
const search = JSON.parse(
  await evaluate(`JSON.stringify({
    rows: document.querySelectorAll("li.cursor-pointer").length,
    total: (document.body.innerText.match(/共\\s*([\\d,]+)\\s*条/) || [])[1] || null,
    head: (document.querySelector("main")?.innerText || "").replace(/\\s+/g, " ").slice(0, 60),
  })`),
);
check("真机搜索返回结果", search.rows > 0, `rows=${search.rows} 总条数=${search.total} 「${search.head}」`);

/* 4 点击首行起播，用进度条 aria-valuenow 证明真在播 */
if (search.rows > 0) {
  await evaluate(`(() => { const r = document.querySelector("li.cursor-pointer"); if (r) r.click(); return true; })()`);
  let a = -1;
  for (let i = 0; i < 8 && a <= 0; i++) {
    await sleep(i === 0 ? 6000 : 3500);
    a = await evaluate(`(() => { const s = document.querySelector('[role="slider"][aria-label="播放进度"]'); return s ? Number(s.getAttribute("aria-valuenow")) : -1; })()`);
  }
  await sleep(4000);
  const b = await evaluate(`(() => { const s = document.querySelector('[role="slider"][aria-label="播放进度"]'); return s ? Number(s.getAttribute("aria-valuenow")) : -1; })()`);
  const title = await evaluate(`(() => {
    const t = document.querySelector('footer')?.innerText || document.body.innerText;
    return t.replace(/\\s+/g, " ").slice(0, 50);
  })()`);
  check("真机起播且进度递增", b > a && b > 0, `${a}s → ${b}s | ${title}`);

  /* 5 原生后台服务与通知（真机壳核心能力） */
  const svc = JSON.parse(
    await evaluate(`JSON.stringify({ bridge: typeof window.Capacitor, platform: window.Capacitor?.getPlatform?.() || null })`),
  );
  check("真机原生桥可用", svc.bridge !== "undefined", `window.Capacitor=${svc.bridge} platform=${svc.platform}`);
}

/* 6 页面级 JS 异常为零 */
const errors = JSON.parse(
  await evaluate(`JSON.stringify((window.__ERROR_TRACKER__?.snapshot?.() || []).filter(e => e.kind === "render"))`),
);
check("真机无渲染级 JS 异常", Array.isArray(errors) && errors.length === 0, `render 异常=${errors?.length ?? 0}`);

const pass = results.filter((r) => r.ok).length;
console.log(`\n===== 真机 WebView 结果: ${pass}/${results.length} 通过 =====`);
ws.close();
process.exit(pass === results.length ? 0 : 1);
