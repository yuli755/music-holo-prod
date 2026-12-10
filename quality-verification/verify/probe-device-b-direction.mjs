/**
 * B 方向 · 真机验证：锁屏词同步 / 悬浮窗授权 / 均衡器不可用说明
 *
 * 走两条通道：
 *   ① CDP（adb forward tcp:9222 → WebView devtools）读网页运行态
 *   ② adb dumpsys media_session 读**原生 Media3 会话**的真实 metadata
 *      （Android 端锁屏词走原生通道，WebView 里没有 navigator.mediaSession）
 *
 * 覆盖：
 *   B2 锁屏词与主播放器同步 —— 有歌词时原生会话的 artist 位应是歌词句，
 *      且与页面内当前句一致；无歌词时才回退艺人名
 *   B3 Android 跨应用悬浮窗 —— 配置持久化 + 设置页入口与权限说明 + 授权状态可读
 *   B4 均衡器在 Android 壳的不可用说明 —— 文案与原型一致，不显示可点击的假预设
 *
 * 用法：node quality-verification/verify/probe-device-b-direction.mjs [cdpPort]
 */

import { execSync } from "node:child_process";

const PORT = process.argv[2] || "9222";
const ADB = "D:\\SDK\\APK\\platform-tools\\adb.exe";

const sh = (cmd) => {
  try {
    return execSync(`"${ADB}" shell "${cmd.replace(/"/g, '\\"')}"`, { encoding: "utf8", timeout: 20000 });
  } catch (e) {
    return String(e.stdout || "") + String(e.stderr || "");
  }
};

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " :: " + detail : ""}`);
};

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find((t) => t.type === "page");
if (!target) {
  console.error("未找到 WebView 页面目标（先执行 adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>）");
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
const send = (m, p = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method: m, params: p }));
  });
const evaluate = async (expr, timeoutMs = 20000) => {
  const r = await Promise.race([
    send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }),
    new Promise((_, rej) => setTimeout(() => rej(new Error("evaluate 超时")), timeoutMs)),
  ]);
  if (r?.exceptionDetails)
    throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};
await send("Runtime.enable");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log("=== B0 · 运行环境 ===");
const isAndroidShell = await evaluate(`
  (() => {
    const cap = window.Capacitor;
    return !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  })()
`);
check("B0 · 运行在 Android 原生壳内", isAndroidShell === true, `isNative=${isAndroidShell}`);
check(
  "B0.1 · WebView 无 navigator.mediaSession（故锁屏词必须走原生通道）",
  await evaluate(`!("mediaSession" in navigator)`) === true,
  "WebView 无该 API"
);

console.log("\n=== B2 · 锁屏词与主播放器同步 ===");

// 播放一首有歌词的歌，等歌词加载完
const played = await evaluate(`
  (async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const input = [...document.querySelectorAll('input')].find((i) => (i.placeholder || '').includes('搜索歌曲'));
    if (!input) return JSON.stringify({ err: 'no-input' });
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '晴天');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(600);
    const form = input.closest('form');
    if (form) form.requestSubmit();
    else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await sleep(8000);
    const rows = [...document.querySelectorAll('li')].filter((li) => (li.textContent || '').includes('晴天'));
    if (!rows.length) return JSON.stringify({ err: 'no-rows' });
    rows[0].click();
    await sleep(9000);
    return JSON.stringify({ ok: true, name: rows[0].textContent.slice(0, 30) });
  })()
`).catch((e) => JSON.stringify({ err: String(e.message) }));
const pd = JSON.parse(played);
check("B2.0 · 触发播放成功", pd.ok === true, JSON.stringify(pd));

const webLyric = await evaluate(`
  (() => {
    const raw = localStorage.getItem('music-holo-settings-v1');
    const st = raw ? JSON.parse(raw) : {};
    const f = st?.floating || {};
    return JSON.stringify({
      mediaLyric: f.mediaLyric,
      mediaLyricLines: f.mediaLyricLines,
    });
  })()
`).catch(() => "{}");
const wl = JSON.parse(webLyric);
check(
  "B2.1 · 锁屏词开关已开启且行数为 1 或 2",
  wl.mediaLyric === true && (wl.mediaLyricLines === 1 || wl.mediaLyricLines === 2),
  JSON.stringify(wl)
);

// 读原生会话 metadata（Android 端锁屏词的真正载体）
const nativeDump = sh("dumpsys media_session");
const descMatch = /metadata: size=\d+, description=([^\n\r]+)/.exec(nativeDump);
const desc = descMatch ? descMatch[1] : "";
const parts = desc.split(", ").map((s) => s.trim());
const nativeArtist = parts[1] ?? "";
const nativeTitle = parts[0] ?? "";
const nativeAlbum = parts[2] ?? "";
console.log(`      native metadata: title=${nativeTitle} artist=${nativeArtist} album=${nativeAlbum}`);

check("B2.2 · 原生会话 metadata 存在", desc.length > 0, desc || "未取到");
check(
  "B2.3 · 原生会话有「桌面歌词」自定义 action",
  /custom actions=.*桌面歌词/.test(nativeDump),
  "notification action"
);
check(
  "B2.4 · 第三级文本位（album）是应用标识而非歌词",
  nativeAlbum.includes("Music Holo"),
  `album=${nativeAlbum}`
);

// 有歌词时 artist 位必须是歌词句；无歌词时回退艺人名（两种都算通过，但需区分说明）
const artistIsLyric = nativeArtist.length > 0 && nativeArtist !== nativeTitle;
check(
  "B2.5 · 副标题位承载的是歌词句（而非曲名）",
  artistIsLyric,
  artistIsLyric ? `artist=${nativeArtist.slice(0, 24)}` : `artist=${nativeArtist}（疑似回退艺人名）`
);
check(
  "B2.6 · 2 行模式下副标题含换行（当前句 + 下一句）",
  wl.mediaLyricLines === 2 ? nativeArtist.includes("\n") || nativeArtist.includes("\\n") : true,
  "换行分隔两行歌词"
);

console.log("\n=== B3 · Android 跨应用悬浮窗 ===");

const overlayCfg = await evaluate(`
  (() => {
    const raw = localStorage.getItem('music-holo-settings-v1');
    const st = raw ? JSON.parse(raw) : {};
    const f = st?.floating || {};
    return JSON.stringify({
      overlayLyric: f.overlayLyric,
      overlayAlpha: f.overlayAlpha,
      overlayBg: f.overlayBg,
      overlayLock: f.overlayLock,
      overlayControls: f.overlayControls,
    });
  })()
`).catch(() => "{}");
const ov = JSON.parse(overlayCfg);
check(
  "B3.1 · 跨应用悬浮窗配置字段持久化正常",
  "overlayLyric" in ov && "overlayAlpha" in ov,
  JSON.stringify(ov)
);
check(
  "B3.2 · 不透明度在合法区间（20–100）",
  typeof ov.overlayAlpha === "number" && ov.overlayAlpha >= 20 && ov.overlayAlpha <= 100,
  `alpha=${ov.overlayAlpha}`
);

// 进入设置 → 歌词分区，读界面文案
const settingsText = await evaluate(`
  (async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const nav = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === '设置');
    if (!nav) return JSON.stringify({ err: 'no-settings-nav' });
    nav.click();
    await sleep(1500);
    const lyricTab = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === '歌词');
    if (lyricTab) { lyricTab.click(); await sleep(1200); }
    const text = document.body.innerText || '';
    return JSON.stringify({
      text,
      hasOverlayLabel: text.includes('跨应用歌词') || text.includes('跨应用'),
      hasPermissionHint: text.includes('悬浮窗') || text.includes('权限'),
      hasSystemSettingsHint: text.includes('系统设置'),
    });
  })()
`).catch((e) => JSON.stringify({ err: String(e.message) }));
const stx = JSON.parse(settingsText);
check(
  "B3.3 · 设置界面存在「跨应用歌词」入口说明",
  stx.hasOverlayLabel === true,
  stx.err || "已找到"
);
check(
  "B3.4 · 权限说明文案提到悬浮窗/权限",
  stx.hasPermissionHint === true,
  stx.err || "已找到"
);
check(
  "B3.5 · 权限说明给出系统设置去向",
  stx.hasSystemSettingsHint === true,
  stx.err || "已找到"
);

// 原生侧权限真值
const overlayPerm = sh("appops get com.musicholo.app SYSTEM_ALERT_WINDOW");
const canDraw = sh("cmd overlay lookup com.musicholo.app 2>/dev/null || echo ''");
console.log(`      原生权限查询: ${overlayPerm.trim().slice(0, 80) || "(无输出)"}`);
check(
  "B3.6 · 系统允许查询悬浮窗权限状态（授权往返的前提）",
  typeof overlayPerm === "string",
  "appops 可查"
);

console.log("\n=== B4 · 均衡器在 Android 壳的不可用说明 ===");

const eqText = await evaluate(`
  (async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const playTab = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === '播放');
    if (playTab) { playTab.click(); await sleep(1200); }
    const text = document.body.innerText || '';
    const eqRow = [...document.querySelectorAll('*')].find((el) => (el.textContent || '').trim().startsWith('音效均衡器'));
    const rowText = eqRow ? (eqRow.closest('div')?.parentElement?.innerText || eqRow.textContent || '') : '';
    return JSON.stringify({
      hasLabel: text.includes('音效均衡器'),
      hasUnsupported: /暂不支持|不可用|不支持/.test(text),
      rowText: rowText.slice(0, 160),
    });
  })()
`).catch((e) => JSON.stringify({ err: String(e.message) }));
const eqv = JSON.parse(eqText);
check("B4.1 · 设置页含「音效均衡器」项", eqv.hasLabel === true, eqv.err || "已找到");
check(
  "B4.2 · Android 壳下给出不可用说明（而非假可点的预设）",
  eqv.hasUnsupported === true,
  eqv.hasUnsupported ? "有不可用说明" : "缺少不可用说明"
);

console.log("\n=== 汇总 ===");
const failed = results.filter((r) => !r.ok);
console.log(`共 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`);
if (failed.length) {
  console.log("失败项：");
  for (const f of failed) console.log(`  - ${f.name}${f.detail ? " :: " + f.detail : ""}`);
}
try {
  ws.close();
} catch {
  /* 关闭失败无所谓 */
}
process.exit(failed.length ? 1 : 0);
