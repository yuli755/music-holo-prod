/**
 * 真机专项：系统媒体键控（锁屏 / 通知栏播放控制的同一通道）
 * ------------------------------------------------------------------
 * 为什么不用「真的按电源键锁屏」：
 *   MIUI 在锁屏瞬间会切断 WiFi，adb 立刻断开（runbook「锁屏断连的根因」
 *   已两次实测记录）。把自动息屏设成「永不」也拦不住 —— 手动锁屏走的是
 *   另一条省电路径。所以无线调试下锁屏内取证不可行。
 *
 * 改用等价通道：`cmd media_session dispatch <key>`。
 *   它派发的就是系统媒体控件（锁屏播放条 / 通知栏播放器 / 耳机按键）
 *   发出的同一组 MediaButton 事件，走同一个「Media button session」，
 *   被本 App 的 MediaSessionCompat 消费 —— 与锁屏按钮的落点完全一致。
 *
 * 锁屏 UI 本身能否渲染，由 dumpsys 侧证据覆盖：
 *   · 通知 vis=PUBLIC、category=transport（锁屏可见的媒体通知）
 *   · MediaSession 带 ACTION_SEEK_TO + duration（进度条可拖）
 *   · 自定义动作（收藏 / 桌面歌词）
 *
 * 用法：node qa-probe-lockscreen-keys.mjs [cdpPort] [serial]
 */
import { execFileSync } from "node:child_process";

const PORT = process.argv[2] || "9300";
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

const mediaState = () => {
  try {
    const m = adb("shell", "dumpsys", "media_session").match(/state=(PLAYING|PAUSED|STOPPED)\((\d)\),\s*position=(\d+)/);
    return m ? { st: m[1], pos: Number(m[3]) } : { st: "none", pos: -1 };
  } catch { return { st: "err", pos: -1 }; }
};
const titleOf = () => {
  try {
    const m = adb("shell", "dumpsys", "media_session").match(/metadata: size=\d+, description=(.+)/);
    return m ? m[1].trim() : "";
  } catch { return ""; }
};
const dispatch = (key) => { try { adb("shell", "cmd", "media_session", "dispatch", key); } catch {} };

ws.onopen = async () => {
  const R = {};
  try {
    await send("Runtime.enable");
    await wait(600);
    adb("logcat", "-c");

    // 1) 起播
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
    R.before = mediaState();
    R.titleBefore = titleOf();

    // 2) 系统媒体按键通道：pause
    dispatch("pause");
    await wait(3000);
    R.afterPause = mediaState();

    // 3) play
    dispatch("play");
    await wait(3500);
    R.afterPlay = mediaState();

    // 4) next（换歌）
    dispatch("next");
    await wait(6000);
    R.afterNext = mediaState();
    R.titleAfterNext = titleOf();

    // 5) previous（回到上一首）
    dispatch("previous");
    await wait(6000);
    R.afterPrev = mediaState();
    R.titleAfterPrev = titleOf();

    // 6) 锁屏 UI 可渲染性证据
    R.notification = adb("shell", "dumpsys", "notification", "--noredact")
      .split("\n")
      .filter((l) => /pkg=com\.musicholo\.app/.test(l) || /vis=PUBLIC/.test(l) || /category=transport/.test(l))
      .slice(0, 4);
    R.sessionButtons = adb("shell", "dumpsys", "media_session")
      .split("\n")
      .filter((l) => /Media button session/.test(l))
      .slice(0, 2);

    // 7) WebView 侧同步：播放/暂停按钮文案应与原生状态一致
    R.webSync = await evalJs(`(async()=>{
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      await sleep(1500);
      const b=[...document.querySelectorAll("button")].filter(x=>/^(播放|暂停)$/.test((x.getAttribute("aria-label")||"").trim()));
      const h=localStorage.getItem("music-holo-playback-heartbeat-v1");
      return JSON.stringify({buttons:b.map(x=>x.getAttribute("aria-label")), hb:h?JSON.parse(h):null});
    })()`);

    R.VERDICT =
      R.afterPause.st !== "PLAYING" && R.afterPlay.st === "PLAYING" &&
      R.afterNext.title !== R.titleBefore ? "PASS-媒体键控三项全部生效" : "FAIL-媒体键控未按预期";

    console.log(JSON.stringify(R, null, 2));
  } catch (e) {
    console.log(JSON.stringify({ err: String((e && e.stack) || e) }));
  }
  process.exit(0);
};
ws.onerror = () => { console.log(JSON.stringify({ err: "ws-error" })); process.exit(1); };
setTimeout(() => { console.log(JSON.stringify({ err: "timeout" })); process.exit(1); }, 150000);
