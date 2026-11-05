/**
 * 聚焦复测：系统媒体按键的 play / pause 恢复行为
 * 用法：node qa-probe-mediaplay-pause.mjs [cdpPort] [serial]
 */
import { execFileSync } from "node:child_process";

const PORT = process.argv[2] || "9302";
const SERIAL = process.argv[3] || "192.168.0.194:40985";
const ADB = "D:/SDK/APK/platform-tools/adb.exe";
const adb = (...a) =>
  execFileSync(ADB, ["-s", SERIAL, ...a], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });

const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json());
const t = list.find((x) => x.type === "page");
if (!t) { console.log(JSON.stringify({ err: "no-page" })); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const evalJs = (exp) => send("Runtime.evaluate", { expression: exp, awaitPromise: true, returnByValue: true }).then((r) => r?.result?.value);

const mediaState = () => {
  try {
    const m = adb("shell", "dumpsys", "media_session").match(/state=(PLAYING|PAUSED|STOPPED)\((\d)\),\s*position=(\d+)/);
    return m ? { st: m[1], pos: Number(m[3]) } : { st: "none", pos: -1 };
  } catch { return { st: "err", pos: -1 }; }
};
const dispatch = (key) => { try { adb("shell", "cmd", "media_session", "dispatch", key); } catch {} };
const webPlaying = async () => {
  const raw = await evalJs(`localStorage.getItem("music-holo-playback-heartbeat-v1")`);
  try { return JSON.parse(raw || "{}"); } catch { return {}; }
};

ws.onopen = async () => {
  const R = { steps: [] };
  try {
    await send("Runtime.enable");
    await wait(600);
    adb("logcat", "-c");

    // 先确保在播
    R.hb0 = await webPlaying();
    R.s0 = mediaState();
    R.steps.push({ at: "start", ...R.s0, hb: R.hb0 });

    // pause → 观察 3s / 8s
    dispatch("pause");
    await wait(3000);
    R.sPause3 = mediaState();
    await wait(5000);
    R.sPause8 = mediaState();
    R.hbPause = await webPlaying();
    R.steps.push({ at: "after-pause-8s", ...R.sPause8, hb: R.hbPause });

    // play → 观察 2s / 5s / 9s
    dispatch("play");
    await wait(2000);
    R.sPlay2 = mediaState();
    await wait(3000);
    R.sPlay5 = mediaState();
    await wait(4000);
    R.sPlay9 = mediaState();
    R.hbPlay = await webPlaying();
    R.steps.push({ at: "after-play-9s", ...R.sPlay9, hb: R.hbPlay });

    // 原生日志：媒体按键是否派发到网页
    R.log = adb("logcat", "-d").split("\n")
      .filter((l) => /MediaButton|media session|MediaHolo|dispatch|onPlay|onPause/i.test(l)).slice(-12);

    console.log(JSON.stringify(R, null, 2));
  } catch (e) {
    console.log(JSON.stringify({ err: String((e && e.stack) || e) }));
  }
  process.exit(0);
};
ws.onerror = () => { console.log(JSON.stringify({ err: "ws-error" })); process.exit(1); };
setTimeout(() => { console.log(JSON.stringify({ err: "timeout" })); process.exit(1); }, 90000);
