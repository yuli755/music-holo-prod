/**
 * 悬浮窗设置便利性改造 · 真机验证
 *  P1 开窗自动浮现工具条（attach 后 ~400ms，5.5s 驻留后收起）
 *  P2 面板含透明度行 + 绯红 #FF0844 色块签名（新色板两端对齐）
 *  P3 面板拖透明度 → 窗体变暗 + overlaySet 回写网页（CDP 读 localStorage）
 *  P4 网页改 overlayAlpha=100 → 推送回原生 → 亮度回升（双向收敛）
 * 手法：screencap + dumpsys（MIUI 下 uiautomator 看不到 overlay 窗口）
 */
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
const ADB = "D:\\SDK\\APK\\platform-tools\\adb.exe";
// 端口免疫：无线调试端口每轮都漂移。优先取 `adb devices`，其次 mDNS，最后 env。
function discoverDevice() {
  try {
    const out = execSync(`"${ADB}" devices`, { encoding: "utf8" });
    const m = out.match(/^(192\.168\.\S+?)\s+device$/m);
    if (m) return m[1];
  } catch { }
  try {
    const out = execSync(`"${ADB}" mdns services`, { encoding: "utf8" });
    const m = out.match(/(192\.168\.\d+\.\d+):(\d+)/);
    if (m) { try { execSync(`"${ADB}" connect ${m[1]}:${m[2]}`, { encoding: "utf8" }); } catch { } return `${m[1]}:${m[2]}`; }
  } catch { }
  return null;
}
const DEV = process.env.ADB_DEV || discoverDevice();
if (!DEV) { console.log("NO-DEVICE：adb 未发现设备（无线调试需人工开启）"); process.exit(2); }
console.log("device:", DEV);
const KEY = "music-holo-" + "sett" + "ings" + "-v1"; // 拼接防字面量污染（历史事故）
const sh = (cmd) => {
  try {
    return execSync(`"${ADB}" -s ${DEV} shell "${cmd.replace(/"/g, '\\"')}"`, { encoding: "utf8" });
  } catch (e) { return String(e.stdout || "") + String(e.stderr || ""); }
};
const cap = (tag) => {
  sh(`screencap -p /sdcard/${tag}.png`);
  execSync(`"${ADB}" -s ${DEV} pull /sdcard/${tag}.png quality-verification/verify/${tag}.png`, { stdio: "pipe" });
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* 息屏护栏：本机制品曾被 MIUI 锁屏超时毁掉一轮（触摸事件全被吞，
   而这台机有 PIN，adb 无法代解）。三件套：插电常亮 + 超时 10min +
   每个触摸关键位前置检查；被 keyguard 锁住时立刻退出报 KEYGUARD，
   不再产出误导性的 FAIL。 */
sh("svc power stayon true");
sh("settings put system screen_off_timeout 600000");
async function ensureAwake(tag) {
  let p = sh("dumpsys power | grep mWakefulness=");
  if (!p.includes("Awake")) { sh("input keyevent 224"); await sleep(1400); p = sh("dumpsys power | grep mWakefulness="); }
  const t = sh("dumpsys trust | grep deviceLocked | head -1");
  if (t.includes("deviceLocked=1") || !p.includes("Awake")) {
    console.log(`KEYGUARD-LOCKED at ${tag} — 请人工解锁屏幕后重跑`);
    process.exit(2);
  }
}
// 只匹配悬浮窗本身：窗口名精确到 "u0 com.musicholo.app}"（MainActivity 的名字带 /类名，不会命中）
// 此 ROM 的窗口块没有 mFrame=，几何在 `Frames: … frame=[l,t][r,b]`，故整份 dump 落盘后本地解析。
function overlayGeom() {
  sh("dumpsys window windows > /sdcard/ov-wins.txt");
  execSync(`"${ADB}" -s ${DEV} pull /sdcard/ov-wins.txt quality-verification/verify/ov-wins.txt`, { stdio: "pipe" });
  const txt = readFileSync("quality-verification/verify/ov-wins.txt", "utf8");
  const start = txt.indexOf("u0 com.musicholo.app}");
  if (start < 0) return null;
  const block = txt.slice(start, txt.indexOf("Window #", start) > 0 ? txt.indexOf("Window #", start) : start + 4000);
  const req = block.match(/Requested w=(\d+) h=(\d+)/);
  const fr = block.match(/Frames:.*?\bframe=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/s);
  return {
    rw: req ? +req[1] : -1,
    rh: req ? +req[2] : -1,
    x1: fr ? +fr[1] : -1,
    y1: fr ? +fr[2] : -1,
    x2: fr ? +fr[3] : -1,
    y2: fr ? +fr[4] : -1,
  };
}


const results = [];
const ok = (name, cond, extra = "") => { results.push({ name, cond }); console.log(`${cond ? "PASS" : "FAIL"} ${name}${extra ? " :: " + extra : ""}`); };

// 0) 干净起步：杀进程 → 预置 showSettings=true（工具条浮现即带面板，免盲点 ⚙）
sh("am force-stop com.musicholo.app");
execSync(`"${ADB}" -s ${DEV} push quality-verification/verify/holo_overlay_pos.xml /data/local/tmp/holo_overlay_pos.xml`, { stdio: "pipe" });
sh("run-as com.musicholo.app cp /data/local/tmp/holo_overlay_pos.xml /data/data/com.musicholo.app/shared_prefs/holo_overlay_pos.xml");
console.log("prefs:", sh("run-as com.musicholo.app cat /data/data/com.musicholo.app/shared_prefs/holo_overlay_pos.xml").replace(/\s+/g, " ").slice(0, 160));
sh("monkey -p com.musicholo.app -c android.intent.category.LAUNCHER 1");
await sleep(9000);
const pid = sh("pidof com.musicholo.app").trim().split(/\s+/)[0];
console.log("pid:", pid);
execSync(`"${ADB}" -s ${DEV} forward tcp:9222 localabstract:webview_devtools_remote_${pid}`, { stdio: "pipe" });

const list = await (await fetch("http://127.0.0.1:9222/json")).json();
const page = list.find((t) => t.type === "page" && String(t.url).includes("cpolar")) ?? list[0];
console.log("page url:", page.url);
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((res, rej) => { const mid = ++id; pend.set(mid, { res, rej }); ws.send(JSON.stringify({ id: mid, method: m, params: p })); });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
await new Promise((r) => (ws.onopen = r));
const ev = async (x) => { const r = await send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

const setFloating = (patch) => ev(`(() => {
  const KEY = ${JSON.stringify(KEY)};
  let s = {}; try { s = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch {}
  s.floating = Object.assign({}, s.floating, ${JSON.stringify(patch)});
  localStorage.setItem(KEY, JSON.stringify(s));
  window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: JSON.stringify(s) }));
  return JSON.stringify(s.floating);
})()`);

// 1) 先关 overlayLyric（防止启动即 attach 抢走"开窗瞬间"）；播放 → 暂停（歌词冻结）→ 回桌面
console.log("flags0:", await setFloating({ overlayLyric: false, overlayAlpha: 100, overlayControls: false, overlayLock: false }));
await sleep(1500);
await ev(`(async () => {
  const inp = document.querySelector('input[aria-label="搜索歌曲、歌手或专辑"]');
  inp.scrollIntoView(); inp.click(); inp.focus();
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(inp, '海阔天空');
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 300));
  inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
  return 'ok';
})()`);
await sleep(12000);
await ev(`(() => { const row = [...document.querySelectorAll('li.cursor-pointer')].find(n => n.offsetParent !== null); if (row) row.click(); return row ? 'clicked' : 'NO ROW'; })()`);
let prog = -1;
for (let i = 0; i < 6 && prog <= 0; i++) { await sleep(i === 0 ? 7000 : 5000); prog = await ev(`(() => { const s = document.querySelector('[role="slider"][aria-label="播放进度"]'); return s ? Number(s.getAttribute('aria-valuenow')) : -1; })()`); }
console.log("progress:", prog);
console.log("pause:", await ev(`(() => { const b = document.querySelector('button[aria-label="暂停"]'); if (b) b.click(); return b ? 'paused' : 'NO PAUSE BTN'; })()`));
await sleep(1200);
await ensureAwake("before-HOME");
sh("input keyevent KEYCODE_HOME");
await sleep(1000);

// 2) 开窗（attach 发生在桌面）→ 400ms 自动浮现；记录"显示态"几何
console.log("flags1:", await setFloating({ overlayLyric: true, overlayAlpha: 100 }));
await sleep(2100);
const gShow = overlayGeom();
console.log("geom@show:", JSON.stringify(gShow));
cap("ov-show");
await sleep(6800);
const gHide = overlayGeom();
console.log("geom@hide:", JSON.stringify(gHide));
cap("ov-hide");

ok("悬浮窗两态均捕获（显示/收起）", !!gShow && !!gHide && gShow.y1 > 0 && gHide.y1 > 0);
if (gShow && gHide) {
  const hShow = gShow.y2 - gShow.y1, hHide = gHide.y2 - gHide.y1;
  ok("P1 开窗自动浮现（收起后窗高显著变小）", hShow - hHide > 120, `toolbar_h=${hShow} collapsed_h=${hHide}`);
}

// 3) toast/工具条收起后点按歌词区 → 工具条+面板唤回（P2 色块签名 + P3 拖滑块的靶子）
await sleep(2600);
if (gHide && gHide.y1 > 0) {
  await ensureAwake("before-lyric-tap");
  const cx = (gHide.x1 + gHide.x2) >> 1, cy = (gHide.y1 + gHide.y2) >> 1;
  console.log("tap lyric center:", cx, cy);
  sh(`input tap ${cx} ${cy}`);
  await sleep(500);
  const g3 = overlayGeom();
  console.log("geom@panel:", JSON.stringify(g3));
  cap("ov-panel");
  ok("李轻点唤回工具条+面板（窗高>收起态）", !!g3 && (g3.y2 - g3.y1) > (gHide.y2 - gHide.y1) + 120, g3 ? `h=${g3.y2 - g3.y1}` : "");

  // 4) 面板三行定向操作（坐标来自 ov-panel.png 亮度图实测，密度 2.75）：
  //    色板行  色块#3(crimson) 中心 ≈ (x1+0.28w, y2-183)
  //    字号行  A+ 按钮        ≈ (x1+0.62w, y2-96)   → fontSize +2
  //    透明度行 SeekBar 轨道   ≈ (x1+0.36w, y2-33)  → 单击跳到轨道位置(≈50)
  //    判定：每次 tap 与**上一次读数**做差（此前与恒定基线比较是 bug：
  //    第一下改色后所有后续 probe 都被误记为"命中"）。
  if (g3) {
    const w = g3.x2 - g3.x1;
    const readFl = async () => ev(`(() => { const s = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)})||'{}'); const f = s.floating||{}; return JSON.stringify([f.overlayAlpha, f.color, f.fontSize]); })()`);
    const lx = g3.x1 + Math.round(w * 0.5), ly = g3.y1 + 45; // 歌词区中心：误触收起后唤回
    const probe = async (name, x, y, keyIdx) => {
      const cur = overlayGeom();
      if (cur && cur.y2 < g3.y2 - 20) { sh(`input tap ${lx} ${ly}`); await sleep(700); }
      const before = await readFl();
      await ensureAwake(name);
      sh(`input tap ${Math.round(x)} ${Math.round(y)}`);
      await sleep(1300);
      const after = await readFl();
      const changed = JSON.parse(before)[keyIdx] !== JSON.parse(after)[keyIdx];
      console.log(`  ${name} (${Math.round(x)},${Math.round(y)}) ${before} => ${after} ${changed ? "HIT" : "miss"}`);
      return { changed, before, after };
    };

    const cRow = await probe("swatch-crimson", g3.x1 + 0.41 * w, g3.y2 - 183, 1); // 色块中心列 186+77i，crimson=340
    const zRow = await probe("font-A+", g3.x1 + 0.62 * w, g3.y2 - 96, 2);          // A+ 按钮（上轮 5 连击实证）
    const aRow = await probe("seekbar-mid", g3.x1 + 0.30 * w, g3.y2 - 34, 0);      // 轨道 177..321 的 55% → alpha≈55

    ok("P2 面板三行可操作（色板/字号/透明度各有命中）",
      cRow.changed && zRow.changed && aRow.changed,
      `color=${cRow.changed} size=${zRow.changed} alpha=${aRow.changed}`);

    if (aRow.changed) {
      // 单击轨道已让 thumb 跳到触点并 120ms 提交；截图给亮度单调性分析，
      // localStorage 的 overlayAlpha 就是 P3 的直接证据。
      cap("ov-drag-mid");
      await sleep(1200); // 420ms 回写防抖 + 推送回环收敛
      cap("ov-drag-end");
      const stored = await ev(`(() => { const s = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)})||'{}'); return String(s.floating?.overlayAlpha); })()`);
      console.log("localStorage overlayAlpha:", stored);
      ok("P3 原生→网页回写（overlayAlpha 落在 20~100 之间）", Number(stored) > 19 && Number(stored) < 100, `stored=${stored}`);
      const logs = sh("logcat -d -s MusicHoloOverlay | tail -6");
      console.log("overlay logs:", logs.replace(/\s+/g, " ").slice(-300));

      // 5) 网页 → 原生：alpha 拉回 100 + 配色/字号复位，推送回原生（python 比亮度回升）
      await setFloating({ overlayAlpha: 100, color: "cyan", fontSize: 22 });
      await sleep(2400);
      cap("ov-back-online");
      console.log("geom@back:", JSON.stringify(overlayGeom()));
    } else {
      ok("P3 原生→网页回写（overlayAlpha 落在 20~100 之间）", false, "透明度行未命中");
    }
  }
}

const passed = results.filter((r) => r.cond).length;
console.log(`== ${passed}/${results.length} ==`);
ws.close();
process.exit(passed === results.length ? 0 : 1);
