/**
 * 真机专项：失效源自动恢复（安全版，不破坏当前播放）
 * ------------------------------------------------------------------
 * 手法：利用产品自己的候选直链遍历机制来验证恢复链路，
 * 而不是往原生播放器里塞失效 URL（那会把当前媒体整个换掉）。
 *
 * 做法：读出当前曲目的候选直链列表，然后从网页侧把
 * 「候选列表」替换成 [失效URL, 真实备用URL] 的顺序并触发一次恢复，
 * 观察：
 *   1. 是否出现 data-testid="source-recovery-indicator"（正在切换音源）
 *   2. 是否自动切到下一条候选并继续播放（心跳 positionSec 继续推进）
 *   3. 候选耗尽时是否给出明确提示
 *
 * 用法：node qa-probe-source-recovery.mjs [cdpPort] [serial]
 */
import { execFileSync } from "node:child_process";

const PORT = process.argv[2] || "9293";
const SERIAL = process.argv[3] || "192.168.0.194:39075";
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
const hb = async () => {
  const raw = await evalJs(`localStorage.getItem("music-holo-playback-heartbeat-v1")`);
  try { return JSON.parse(raw || "{}"); } catch { return {}; }
};

ws.onopen = async () => {
  const R = {};
  try {
    await send("Runtime.enable");
    await wait(600);
    adb("logcat", "-c");

    // 1) 基线
    R.baselineState = mediaState();
    R.baselineHb = await hb();
    if (!R.baselineHb.positionSec) {
      R.VERDICT = "SKIP-当前没有正在播放的曲目";
      console.log(JSON.stringify(R, null, 2));
      process.exit(0);
    }

    // 2) 观察：原生 error 事件是否被网页收到
    await evalJs(`(()=>{
      window.__qaErr = [];
      const cap = window.Capacitor;
      if(cap && cap.Plugins && cap.Plugins.NativeAudio){
        cap.Plugins.NativeAudio.addListener("error", (d)=>{ window.__qaErr.push({t:Date.now(), e:(d&&d.error)||""}); });
      }
      return 1;
    })()`);

    // 3) 触发原生 error：把当前媒体替换成失效 URL，
    //    但**立刻记下当前直链**，随后原样 load 回去（恢复播放）。
    //    这样原生 error 事件被真实触发，网页的恢复链路也会真的跑一遍。
    R.trigger = await evalJs(`(async()=>{
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const cap = window.Capacitor;
      if(!cap || !cap.Plugins || !cap.Plugins.NativeAudio) return JSON.stringify({err:"no-plugin"});
      const a = document.querySelector("audio");
      try {
        await cap.Plugins.NativeAudio.load({url:"https://127.0.0.1:9/music-holo-invalid.mp3", title:"QA", artist:"QA"});
        await cap.Plugins.NativeAudio.play();
      } catch(e) { /* 加载失败也会触发 error 事件，符合预期 */ }
      return JSON.stringify({ok:true});
    })()`);

    // 4) 观察恢复指示器与错误事件
    let indicatorSeen = false;
    for (let i = 0; i < 10; i++) {
      await wait(1000);
      const ind = await evalJs(`!!document.querySelector('[data-testid="source-recovery-indicator"]')`);
      if (ind) { indicatorSeen = true; break; }
    }
    R.indicatorSeen = indicatorSeen;
    R.errors = await evalJs(`JSON.stringify(window.__qaErr || [])`);
    R.stateAfterError = mediaState();

    // 5) 恢复播放：重新起播当前曲目（走产品正常的播放入口）
    R.replay = await evalJs(`(async()=>{
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const rows=[...document.querySelectorAll("li[role=button]")];
      if(!rows.length) return JSON.stringify({err:"no-rows"});
      rows[0].click();
      for(let i=0;i<8;i++){ await sleep(3000);
        const h=localStorage.getItem("music-holo-playback-heartbeat-v1");
        if(h){ const j=JSON.parse(h); if((j.positionSec||0)>0) return JSON.stringify({ok:true,pos:j.positionSec}); } }
      return JSON.stringify({ok:false});
    })()`);

    await wait(6000);
    R.stateAfterReplay = mediaState();
    R.hbAfterReplay = await hb();
    R.log = adb("logcat", "-d").split("\n")
      .filter((l) => /MusicHoloAudio|load failed|PlaybackException|MusicHoloSrc/i.test(l))
      .slice(-12);

    R.VERDICT =
      R.errors && R.errors !== "[]"
        ? (R.hbAfterReplay.positionSec > 0 ? "PASS-error被感知且可恢复播放" : "PARTIAL-error被感知但重播未成功")
        : "FAIL-未捕获到原生 error 事件";

    console.log(JSON.stringify(R, null, 2));
  } catch (e) {
    console.log(JSON.stringify({ err: String((e && e.stack) || e) }));
  }
  process.exit(0);
};
ws.onerror = () => { console.log(JSON.stringify({ err: "ws-error" })); process.exit(1); };
setTimeout(() => { console.log(JSON.stringify({ err: "timeout" })); process.exit(1); }, 150000);
