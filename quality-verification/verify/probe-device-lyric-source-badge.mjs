/**
 * 真机验证：跨平台歌词来源标注
 * 期待：QQ 曲目播放时，播放页「正在播放」旁出现「歌词来自 QQ音乐」徽标。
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
const evaluate = async (expr, timeoutMs = 60000) => {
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

console.log("=== 1) 搜索 → 切 QQ → 播放 ===");
const played = JSON.parse(await evaluate(`
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const input = [...document.querySelectorAll('input')].find((i) => (i.placeholder || '').includes('搜索歌曲'));
  if (!input) return JSON.stringify({ err: 'no-input' });
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, '李荣浩');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(400);
  const form = input.closest('form');
  if (form) form.requestSubmit(); else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await sleep(9000);

  const tab = [...document.querySelectorAll('button,div[role=button],span[role=button]')]
    .find((x) => (x.textContent || '').includes('QQ') && (x.textContent || '').length < 16);
  if (!tab) return JSON.stringify({ err: 'no-qq-tab' });
  tab.click();
  await sleep(7000);

  const rows = [...document.querySelectorAll('li')];
  if (!rows.length) return JSON.stringify({ err: 'no-rows' });
  rows[0].click();
  await sleep(16000);

  // 打开播放页：点底部播放器封面（底部区域的小图）
  const imgs = [...document.querySelectorAll('img')].filter((i) => {
    const r = i.getBoundingClientRect();
    return r.top > window.innerHeight * 0.72 && r.width > 20 && r.width < 120;
  });
  let opened = false;
  if (imgs.length) {
    const box = imgs[imgs.length - 1].closest('button,div[role=button],a') || imgs[imgs.length - 1];
    box.click();
    await sleep(5000);
    opened = true;
  }

  const body = document.body.textContent || '';
  return JSON.stringify({
    played: (rows[0].textContent || '').replace(/\\s+/g, ' ').slice(0, 40),
    opened,
    hasBadgeQQ: body.includes('歌词来自 QQ音乐') || body.includes('歌词来自QQ音乐'),
    hasBadgeAny: /歌词来自/.test(body),
    playing: body.includes('正在播放'),
  });
})()
`));
console.log("  ", played);
check("QQ 曲目已播放", !!played.played, played.err || played.played);
check("进入播放页（含「正在播放」）", played.playing === true);

console.log("\n=== 2) 打开歌词详情层，检查徽标 ===");
const badge = JSON.parse(await evaluate(`
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // 点「正在播放」胶囊进入详情
  const pill = [...document.querySelectorAll('button')]
    .find((b) => (b.getAttribute('aria-label') || '') === '打开歌词详情');
  if (pill) { pill.click(); await sleep(3000); }
  const body = document.body.textContent || '';
  const badges = (body.match(/歌词来自\\s*[^\\s，。]{1,10}/g) || []);
  return JSON.stringify({
    pillFound: !!pill,
    badges: [...new Set(badges)],
    hasSourceWord: body.includes('歌词来自'),
  });
})()
`));
console.log("  ", badge);
check("找到并点击歌词详情入口", badge.pillFound === true);
check("出现歌词来源标注", badge.hasSourceWord === true, (badge.badges || []).join(" / ") || "未找到");
check("标注为 QQ音乐", (badge.badges || []).some((b) => b.includes("QQ")), (badge.badges || []).join(" / "));

ws.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n结果: ${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
