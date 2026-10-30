/**
 * 桌面歌词悬浮窗 · 端到端自检
 * ==================================================================
 * 回答"怎么验证"。设计前提：MIUI 禁止 adb 注入触摸到某些窗口，
 * 所以**不能靠点网页设置项**来开功能 —— 改走 localStorage 这条真实持久化路径，
 * 让 React 自己读出来再下发原生 intent，走的是和用户手点完全相同的代码链路。
 *
 * 用法：
 *   node deploy/floating-overlay-selftest.mjs          # 跑全部
 *   node deploy/floating-overlay-selftest.mjs --keep   # 跑完保持小窗开着（不还原）
 *
 * 前置：
 *   1. App 已装好并启动
 *   2. adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>
 *   3. 系统已授予「显示在其他应用上层」
 *
 * 退出码：0 = 全部通过；1 = 有断言失败（会打印哪一条）。
 */
import { execFileSync } from "node:child_process";

const ADB = "D:\\SDK\\APK\\platform-tools\\adb.exe";
const CDP = "http://127.0.0.1:9222";
const SETTINGS_KEY = "music-holo-settings-v1";
const DPI = 2.75;
const KEEP = process.argv.includes("--keep");

let pass = 0, fail = 0;
const failures = [];

function ok(name, detail) {
  pass++;
  console.log(`  PASS  ${name}${detail ? "  —  " + detail : ""}`);
}
function bad(name, detail) {
  fail++;
  failures.push(name + (detail ? " — " + detail : ""));
  console.log(`  FAIL  ${name}${detail ? "  —  " + detail : ""}`);
}
function check(name, cond, detail) {
  cond ? ok(name, detail) : bad(name, detail);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...args) => {
  try {
    return execFileSync(ADB, ["shell", ...args], { encoding: "utf8" });
  } catch (e) {
    return "";
  }
};

/* ---------------- CDP ---------------- */

async function connect() {
  const list = await (await fetch(`${CDP}/json`)).json();
  const page = list.find((t) => t.type === "page");
  if (!page) throw new Error("no WebView page on CDP");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 1;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const send = (method, params = {}) =>
    new Promise((r) => { const k = id++; pending.set(k, r); ws.send(JSON.stringify({ id: k, method, params })); });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error("JS: " + JSON.stringify(r.result.exceptionDetails).slice(0, 200));
    return r.result?.result?.value;
  };
  return { ev, close: () => ws.close() };
}

/* ---------------- 窗口探测 ---------------- */

function probeOverlay() {
  const dump = adb("dumpsys", "window", "windows");
  const lines = dump.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!/Window #\d+ Window\{[0-9a-f]+ u0 com\.musicholo\.app\}:/.test(lines[i])) continue;
    // 确认这个窗口是 APPLICATION_OVERLAY（App 还有 MainActivity 窗口，别抓错）
    let isOverlay = false;
    for (let j = i; j < Math.min(i + 10, lines.length); j++) {
      if (/ty=APPLICATION_OVERLAY/.test(lines[j])) { isOverlay = true; break; }
    }
    if (!isOverlay) continue;

    let frame = null, flags = "", touchable = true;
    for (let j = i; j < Math.min(i + 22, lines.length); j++) {
      const l = lines[j].replace(/\s+/g, " ").trim();
      if (/^fl=/.test(l)) {
        flags = l;
        touchable = !/NOT_TOUCHABLE/.test(l);
      }
      const m = l.match(/frame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/);
      if (m && !frame) {
        frame = { x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4] };
        frame.w = frame.x1 - frame.x0;
        frame.h = frame.y1 - frame.y0;
      }
    }
    return { present: true, frame, flags, touchable };
  }
  return { present: false };
}

function overlayServiceRunning() {
  return /OverlayLyricService/.test(adb("dumpsys", "activity", "services", "com.musicholo.app"));
}

/* ---------------- 主流程 ---------------- */

console.log("== 桌面歌词悬浮窗 自检 ==\n");

const appPid = adb("pidof", "com.musicholo.app").trim();
if (!appPid) {
  console.log("  App 没在跑，先启动它：adb shell monkey -p com.musicholo.app -c android.intent.category.LAUNCHER 1");
  process.exit(1);
}
console.log(`  App pid = ${appPid}   (density ${DPI}, 1dp = ${DPI}px)\n`);

const { ev, close } = await connect();
const readFloating = async () =>
  JSON.parse(await ev(`JSON.stringify((JSON.parse(localStorage.getItem('${SETTINGS_KEY}')||'{}').floating)||{})`));
const patchFloating = async (patch) =>
  ev(`(()=>{
    const K='${SETTINGS_KEY}';
    const s = JSON.parse(localStorage.getItem(K)||'{}');
    s.floating = Object.assign({}, s.floating, ${JSON.stringify(patch)});
    const raw = JSON.stringify(s);
    localStorage.setItem(K, raw);
    window.dispatchEvent(new StorageEvent('storage', { key: K, newValue: raw }));
    return 'ok';
  })()`);

const original = await readFloating();

/* ---- 1. 开关链路 ---- */
console.log("[1] 功能开关链路（localStorage → React → 原生 intent）");
await patchFloating({ overlayLyric: true, overlayControls: true, overlayLock: false, overlayBg: 0 });
await sleep(9000);

let st = probeOverlay();
check("悬浮窗已挂载", st.present, st.present ? `frame ${st.frame.w}x${st.frame.h}px` : "未找到 APPLICATION_OVERLAY 窗口");
check("OverlayLyricService 在跑", overlayServiceRunning());

if (!st.present) {
  console.log("\n  后续检查需要窗口，提前结束。");
  close();
  process.exit(1);
}

/* ---- 2. 尺寸 ---- */
console.log("\n[2] 控制行尺寸（对标网易云实测窗宽 201dp）");
const wDp = st.frame.w / DPI;
check("窗宽 ≈ 201dp ± 8", Math.abs(wDp - 201) <= 8, `实测 ${st.frame.w}px = ${wDp.toFixed(1)}dp`);
check("窗口可触摸", st.touchable, st.flags);

/* ---- 3. 设置面板开合 ---- */
console.log("\n[3] 设置面板开合（点「设置」按钮）");
const f = st.frame;
const btnCloseX = f.x0 + Math.round(181.5 * DPI);   // 第 5 个按钮中心
const btnSettingsX = f.x0 + Math.round(141 * DPI);  // 第 4 个按钮中心
const ctrlY = f.y1 - Math.round(14 * DPI);

adb("input", "tap", String(btnSettingsX), String(ctrlY));
await sleep(2500);
const st2 = probeOverlay();
check("面板展开后窗口变高", st2.present && st2.frame.h > f.h + 60,
      st2.present ? `高 ${f.h}px → ${st2.frame.h}px` : "窗口消失");

/* ---- 4. 锁定不碰 flags ---- */
console.log("\n[4] 面板「锁定」只禁拖动，不改窗口 flags");
if (st2.present) {
  const lockX = st2.frame.x0 + Math.round(181.5 * DPI);
  const lockY = st2.frame.y1 - Math.round(20 * DPI);
  adb("input", "tap", String(lockX), String(lockY));
  await sleep(2000);
  const st3 = probeOverlay();
  check("锁定后窗口仍可触摸（否则面板会把自己锁死）", st3.present && st3.touchable, st3.flags);
}

/* ---- 5. 关闭链路 ---- */
console.log("\n[5] 「关闭」= 撤窗 + 停服务 + 网页状态同步");
const st4 = probeOverlay();
if (st4.present) {
  adb("input", "tap", String(st4.frame.x0 + Math.round(181.5 * DPI)), String(st4.frame.y1 - Math.round(14 * DPI)));
  await sleep(4000);
  const st5 = probeOverlay();
  check("悬浮窗已消失", !st5.present);
  check("OverlayLyricService 已停", !overlayServiceRunning());
  const after = await readFloating();
  check("网页侧 overlayLyric 同步为 false", after.overlayLyric === false, `实际 ${after.overlayLyric}`);
}

/* ---- 6. 还原 ---- */
if (!KEEP) {
  console.log("\n[6] 还原原设置");
  await patchFloating({ overlayLyric: original.overlayLyric, overlayControls: original.overlayControls,
                        overlayLock: original.overlayLock, overlayBg: original.overlayBg });
  await sleep(6000);
  ok("已还原", JSON.stringify({ lyric: original.overlayLyric, controls: original.overlayControls, bg: original.overlayBg }));
}

close();
console.log(`\n== 结果：${pass} 通过 / ${fail} 失败 ==`);
if (fail) {
  console.log("\n失败项：");
  failures.forEach((x) => console.log("  · " + x));
}
process.exit(fail ? 1 : 0);
