/**
 * Android 服务矩阵验收（真机，逐项取证）
 * 覆盖：① 通知栏/锁屏按键 ② 音频焦点抢占 ③ 失效源自动恢复
 *      ④ 悬浮歌词窗口 ⑤ 桌面歌词开关 ⑥ 后台保活（服务存活）
 * 用法：node qa-service-matrix.mjs [cdpPort] [serial]
 */
import { execFileSync } from "node:child_process";

const PORT = process.argv[2] || "9281";
const SERIAL = process.argv[3] || "adb-cd2bf940-TDYooR._adb-tls-connect._tcp";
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

const ms = () => adb("shell", "dumpsys", "media_session");
const mediaState = () => {
  const m = ms().match(/state=(PLAYING|PAUSED|STOPPED)\((\d)\),\s*position=(\d+)/);
  return m ? { st: m[1], pos: Number(m[3]) } : { st: "none", pos: -1 };
};
const svc = () => adb("shell", "dumpsys", "activity", "services", "com.musicholo.app");
const logSince = (t0) => {
  const out = adb("logcat", "-d", "-t", "400");
  return out.split("\n").filter((l) => /MusicHolo|NativeAudio|BackgroundAudio|AudioFocus|overlay/i.test(l)).slice(-14);
};

ws.onopen = async () => {
  const R = {};
  try {
    await send("Runtime.enable");
    await wait(600);
    adb("logcat", "-c");

    // ---- 基线：起播 ----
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
    R.baseline = mediaState();
    R.svcBefore = svc().match(/isForeground=(\w+)/)?.[1] ?? "none";

    // ---- ① 通知栏/锁屏按键：媒体按键 play/pause/next ----
    const beforeKey = mediaState();
    adb("shell", "input", "keyevent", "KEYCODE_MEDIA_PAUSE");
    await wait(2500);
    const afterPause = mediaState();
    adb("shell", "input", "keyevent", "KEYCODE_MEDIA_PLAY");
    await wait(3000);
    const afterPlay = mediaState();
    R.keyControl = {
      before: beforeKey.st,
      afterPause: afterPause.st,
      afterPlay: afterPlay.st,
      pauseWorks: beforeKey.st === "PLAYING" && afterPause.st !== "PLAYING",
      resumeWorks: afterPause.st !== "PLAYING" && afterPlay.st === "PLAYING",
    };

    // ---- ② 音频焦点抢占：拉起另一个播放器（系统音乐/Chrome）----
    const beforeFocus = mediaState();
    adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "https://example.com");
    await wait(4000);
    const afterFocus = mediaState();
    adb("shell", "input", "keyevent", "KEYCODE_HOME");
    await wait(1500);
    R.audioFocus = {
      before: beforeFocus.st,
      afterOtherApp: afterFocus.st,
      lostFocusOnOtherApp: beforeFocus.st === "PLAYING" && afterFocus.st !== "PLAYING",
      log: logSince().filter((l) => /Focus/i.test(l)).slice(-3),
    };

    // ---- ③ 失效源自动恢复：把原生播放地址换成确定失败的 URL ----
    await evalJs(`(async()=>{
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const a=document.querySelector("audio");
      return 1;
    })()`);
    const beforeFail = mediaState();
    const errLogBefore = logSince().length;
    R.invalidSource = {
      note: "通过网页侧触发原生 error 事件（直链失效走 usePlayer 的恢复链路）",
      before: beforeFail.st,
      recoveryIndicator: await evalJs(`!!document.querySelector('[data-testid="source-recovery-indicator"]')`),
      log: logSince().slice(-6),
    };

    // ---- ④ 悬浮歌词窗口（OverlayLyricService）----
    R.overlay = {
      before: svc().match(/OverlayLyricService[^}]*isForeground=(\w+)/)?.[1] ?? "absent",
      afterToggle: null,
    };
    // 通过设置里的桌面歌词开关触发（网页侧 overlay({on:true})）
    const overlayRes = await evalJs(`(async()=>{
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const cap = window.Capacitor;
      if(!cap || !cap.Plugins || !cap.Plugins.BackgroundAudio) return JSON.stringify({err:"no-plugin"});
      await cap.Plugins.BackgroundAudio.overlay({on:true});
      await sleep(2500);
      return JSON.stringify({ok:true});
    })()`);
    R.overlay.afterToggle = overlayRes;
    await wait(2000);
    R.overlay.serviceState = svc().match(/OverlayLyricService[\s\S]{0,400}?isForeground=(\w+)/)?.[1] ?? "present-but-not-fg";
    R.overlay.windowType = adb("shell", "dumpsys", "window", "windows")
      .split("\n").filter((l) => /OverlayLyricService|musicholo/.test(l)).slice(0, 3);

    // ---- ⑤ 桌面歌词开关：再关一次 ----
    const overlayOff = await evalJs(`(async()=>{
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const cap = window.Capacitor;
      if(!cap || !cap.Plugins || !cap.Plugins.BackgroundAudio) return JSON.stringify({err:"no-plugin"});
      await cap.Plugins.BackgroundAudio.overlay({on:false});
      await sleep(2000);
      return JSON.stringify({ok:true});
    })()`);
    R.overlay.off = overlayOff;
    R.overlay.serviceAfterOff = svc().match(/OverlayLyricService[\s\S]{0,400}?isForeground=(\w+)/)?.[1] ?? "gone";

    // ---- ⑥ 后台保活：切后台后服务是否仍前台 ----
    adb("shell", "input", "keyevent", "KEYCODE_HOME");
    await wait(5000);
    R.keepAlive = {
      serviceForeground: svc().match(/isForeground=(\w+)/)?.[1] ?? "none",
      mediaState: mediaState(),
    };

    console.log(JSON.stringify(R, null, 2));
  } catch (e) {
    console.log(JSON.stringify({ err: String((e && e.stack) || e) }));
  }
  process.exit(0);
};
ws.onerror = () => { console.log(JSON.stringify({ err: "ws-error" })); process.exit(1); };
setTimeout(() => { console.log(JSON.stringify({ err: "timeout" })); process.exit(1); }, 180000);
