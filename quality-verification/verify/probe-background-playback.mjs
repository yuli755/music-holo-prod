/**
 * 后台播放对照实验：起播 → 切后台 → 逐秒采样 MediaSession 状态
 * 用法：node qa-bg-diag.mjs [cdpPort] [serial]
 */
import { execFileSync } from "node:child_process";

const PORT = process.argv[2] || "9260";
const SERIAL = process.argv[3] || "192.168.0.194:40641";
const ADB = "D:/SDK/APK/platform-tools/adb.exe";
const adb = (...a) => execFileSync(ADB, ["-s", SERIAL, ...a], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });

const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json());
const t = list.find((x) => x.type === "page");
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const evalJs = (exp) => send("Runtime.evaluate", { expression: exp, awaitPromise: true, returnByValue: true }).then((r) => r?.result?.value);

function state() {
  try {
    const txt = adb("shell", "dumpsys", "media_session");
    const m = txt.match(/state=(PLAYING|PAUSED|STOPPED)\((\d)\),\s*position=(\d+)/);
    return m ? { st: m[1], pos: Number(m[3]) } : { st: "none", pos: -1 };
  } catch { return { st: "err", pos: -1 }; }
}

ws.onopen = async () => {
  const out = { samples: [] };
  try {
    await send("Runtime.enable");
    await wait(800);
    // 起播
    out.play = await evalJs(`(async()=>{
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const rows=[...document.querySelectorAll("li[role=button]")];
      if(!rows.length) return JSON.stringify({err:"no-rows"});
      rows[0].click(); await sleep(12000);
      return JSON.stringify({picked:rows[0].innerText.slice(0,36).replace(/\\n/g," | ")});
    })()`);
    out.afterPlay = state();

    // 切后台，逐秒采样 24 秒
    adb("shell", "input", "keyevent", "KEYCODE_HOME");
    out.t0 = state();
    for (let i = 1; i <= 12; i++) {
      await wait(2000);
      out.samples.push({ t: i * 2, ...state() });
    }
    const ps = out.samples.map((s) => s.pos);
    out.minPos = Math.min(...ps);
    out.maxPos = Math.max(...ps);
    out.advanced = out.maxPos - out.minPos;
    out.VERDICT = out.advanced > 3000 ? "PASS-后台进度推进" : "FAIL-后台进度未推进";

    console.log(JSON.stringify(out, null, 2));
  } catch (e) {
    console.log(JSON.stringify({ err: String((e && e.stack) || e) }));
  }
  process.exit(0);
};
ws.onerror = () => { console.log(JSON.stringify({ err: "ws-error" })); process.exit(1); };
setTimeout(() => { console.log(JSON.stringify({ err: "timeout" })); process.exit(1); }, 120000);
