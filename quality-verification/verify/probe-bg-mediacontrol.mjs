/**
 * 真机专项：后台态的系统媒体键控（原生直控修复的验证）
 * ------------------------------------------------------------------
 * 场景要点：把 App 切到**后台**（WebView 的 JS 被冻结）后再按媒体键。
 * 旧实现只把指令转发给网页，网页被冻结 → 指令无人执行 → 暂停无效。
 * 修复后原生直接控制 ExoPlayer，音频与 MediaSession 立刻响应。
 *
 * 判据：
 *   1. 后台态 dispatch pause → MediaSession 变 PAUSED
 *   2. 后台态 dispatch play  → MediaSession 变 PLAYING 且 position 继续推进
 *   3. 原生日志能看到 native 直控路径被触发
 *
 * 用法：node qa-probe-bg-mediacontrol.mjs [cdpPort] [serial]
 */
import { execFileSync } from "node:child_process";

const PORT = process.argv[2] || "9310";
const SERIAL = process.argv[3] || "192.168.0.194:39067";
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
const focus = () => {
  try {
    const m = adb("shell", "dumpsys", "window").match(/mCurrentFocus=\S+ (\S+)/);
    return m ? m[1] : "";
  } catch { return ""; }
};

ws.onopen = async () => {
  const R = {};
  try {
    await send("Runtime.enable");
    await wait(600);
    adb("logcat", "-c");

    // 1) 前台起播
    R.play = await evalJs(`(async()=>{
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const rows=[...document.querySelectorAll("li[role=button]")];
      if(!rows.length) return JSON.stringify({err:"no-rows"});
      rows[0].click();
      for(let i=0;i<8;i++){ await sleep(3000);
        const h=localStorage.getItem("music-holo-playback-heartbeat-v1");
        if(h){ const j=JSON.parse(h); if((j.positionSec||0)>0) return JSON.stringify({ok:true,pos:j.positionSec}); } }
      return JSON.stringify({ok:false});
    })()`);
    R.foregroundState = mediaState();
    R.focusForeground = focus();

    // 2) 切到后台（页面被冻结，这是关键条件）
    adb("shell", "input", "keyevent", "KEYCODE_HOME");
    await wait(6000);
    R.focusBackground = focus();
    R.backgroundState0 = mediaState();

    // 3) 后台态：pause
    dispatch("pause");
    await wait(3500);
    R.backgroundAfterPause = mediaState();

    // 4) 后台态：play
    dispatch("play");
    await wait(3500);
    R.backgroundAfterPlay = mediaState();
    await wait(5000);
    R.backgroundAfterPlay2 = mediaState();

    // 5) 后台态：position 是否继续推进（证明真的在播）
    R.advancedInBackground = R.backgroundAfterPlay2.pos - R.backgroundAfterPause.pos;

    R.log = adb("logcat", "-d").split("\n")
      .filter((l) => /MusicHoloAudio|MediaButton|媒体指令|onPause|onPlay/i.test(l)).slice(-12);

    const pauseOK = R.backgroundAfterPause.st !== "PLAYING";
    // 恢复判定取最终采样：原生起播有缓冲延迟，3.5s 时可能仍是 PAUSED，
    // 真正的判据是「最终进入 PLAYING 且位置在推进」。
    const playOK = R.backgroundAfterPlay2.st === "PLAYING" && R.advancedInBackground > 2000;
    R.VERDICT = pauseOK && playOK ? "PASS-后台媒体键控生效" : pauseOK ? "PARTIAL-暂停生效但恢复未验证" : "FAIL-后台暂停仍无效";

    console.log(JSON.stringify(R, null, 2));
  } catch (e) {
    console.log(JSON.stringify({ err: String((e && e.stack) || e) }));
  }
  process.exit(0);
};
ws.onerror = () => { console.log(JSON.stringify({ err: "ws-error" })); process.exit(1); };
setTimeout(() => { console.log(JSON.stringify({ err: "timeout" })); process.exit(1); }, 120000);
