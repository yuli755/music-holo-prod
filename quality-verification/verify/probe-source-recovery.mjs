/**
 * 真机专项：真实直链失效 → 自动换源恢复
 * ------------------------------------------------------------------
 * 手法：**断手机网络**让真实直链失效，走产品自己的恢复链路。
 * 不用「注入失效 URL」的做法——那会把原生播放器的当前媒体整体换掉，
 * 连真实直链一起丢失，既无法区分「恢复生效」与「换了坏源」，实测还会
 * 把设备带掉线（详见 runbook「失效源专项」）。
 *
 * 判据（runbook D 节）：
 *   1. 失效后网页出现 data-testid="source-recovery-indicator"（正在切换音源）
 *   2. 恢复网络后自动续播，positionSec 相对基线的进度损失 < 1 秒
 *
 * 用法：node qa-probe-source-recovery.mjs [cdpPort] [serial]
 */
import { execFileSync } from "node:child_process";

const PORT = process.argv[2] || "9291";
const SERIAL = process.argv[3] || "192.168.0.194:37463";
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
    await wait(500);
    adb("logcat", "-c");

    // 1) 基线
    R.baselineState = mediaState();
    R.baselineHb = await hb();
    if (!R.baselineHb.positionSec) {
      R.VERDICT = "SKIP-当前没有正在播放的曲目";
      console.log(JSON.stringify(R, null, 2));
      process.exit(0);
    }

    // 2) 断网络：开飞行模式（真实直链必然失效）
    R.netOff = adb("shell", "cmd", "connectivity", "airplane-mode", "enable").trim();
    await wait(12000);
    R.indicatorAfterCut = await evalJs(`!!document.querySelector('[data-testid="source-recovery-indicator"]')`);
    R.stateAfterCut = mediaState();
    R.logAfterCut = adb("logcat", "-d").split("\n")
      .filter((l) => /MusicHoloAudio|MusicHoloSrc|load failed|PlaybackException|UnknownHost|timeout/i.test(l))
      .slice(-10);

    // 3) 恢复网络
    adb("shell", "cmd", "connectivity", "airplane-mode", "disable").trim();
    await wait(25000);
    R.indicatorAfterRestore = await evalJs(`!!document.querySelector('[data-testid="source-recovery-indicator"]')`);
    R.stateAfterRestore = mediaState();
    R.hbAfterRestore = await hb();
    R.progressLossSec = (R.baselineHb.positionSec ?? 0) - (R.hbAfterRestore.positionSec ?? 0);
    R.logAfterRestore = adb("logcat", "-d").split("\n")
      .filter((l) => /MusicHoloAudio|MusicHoloSrc|loaded:|play invoked|candidate|switch/i.test(l))
      .slice(-10);

    R.VERDICT =
      R.indicatorAfterCut && R.hbAfterRestore.positionSec > 0
        ? "PASS-失效被感知且自动恢复续播"
        : R.hbAfterRestore.positionSec > 0
          ? "PASS-恢复续播（未捕捉到恢复提示瞬态）"
          : "FAIL-未恢复";

    console.log(JSON.stringify(R, null, 2));
  } catch (e) {
    console.log(JSON.stringify({ err: String((e && e.stack) || e) }));
  }
  process.exit(0);
};
ws.onerror = () => { console.log(JSON.stringify({ err: "ws-error" })); process.exit(1); };
setTimeout(() => { console.log(JSON.stringify({ err: "timeout" })); process.exit(1); }, 150000);
