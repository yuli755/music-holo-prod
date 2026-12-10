/**
 * 后台播放长测探针：起播 → 切后台 → 按固定间隔采样 MediaSession 位置
 * 用于 T06/T07 真机验收：验证网页被冻结后原生队列是否继续推进。
 *
 * 用法（PowerShell，需先 adb forward CDP 端口）：
 *   $env:BASE='http://localhost:3001'
 *   node quality-verification/verify/probe-background-playback-long.mjs [cdpPort] [serial] [durationSec] [intervalSec]
 *
 * 示例：测 60 秒，每 5 秒采样一次
 *   node quality-verification/verify/probe-background-playback-long.mjs 9223 <serial> 60 5
 *
 * 退出码：0=PASS，1=FAIL，2=INCOMPLETE（设备/CDP 不可用或中途断连）
 */
import { execFileSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import path from "node:path";

const PORT = process.argv[2] || "9223";
const SERIAL = process.argv[3] || "192.168.0.194:40641";
const DURATION_SEC = Number(process.argv[4] || 60);
const INTERVAL_SEC = Number(process.argv[5] || 5);
const ADB = process.env.ADB || "D:/SDK/APK/platform-tools/adb.exe";
const LOG_DIR = "quality-verification/verify/logs";

const log = (msg) => {
  const line = `[${new Date().toISOString()}] ${msg}`;
  process.stdout.write(line + "\n");
};

const runAdb = (...args) => {
  try {
    return execFileSync(ADB, ["-s", SERIAL, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    throw new Error(`adb failed: ${String((e && e.stderr) || (e && e.message) || e)}`);
  }
};

const adbShell = (...args) => runAdb("shell", ...args);

function mediaSessionState() {
  try {
    const txt = adbShell("dumpsys", "media_session");
    const m = txt.match(/state=(PLAYING|PAUSED|STOPPED)\((\d)\),\s*position=(\d+)/);
    if (!m) return { st: "none", pos: -1, raw: txt.trim().split("\n").filter((l) => l.includes("com.musicholo")).join(" | ") };
    return { st: m[1], pos: Number(m[3]) };
  } catch (e) {
    return { st: "err", pos: -1, err: String(e) };
  }
}

let ws;
let pending = new Map();
let nextId = 0;
let deviceAlive = true;

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    if (!deviceAlive) { reject(new Error("device lost")); return; }
    const mid = ++nextId;
    pending.set(mid, { resolve, reject });
    try { ws.send(JSON.stringify({ id: mid, method, params })); } catch (e) { reject(e); }
  });

const evalJs = (exp) =>
  send("Runtime.evaluate", { expression: exp, awaitPromise: true, returnByValue: true }).then((r) => r?.result?.value);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const ensureDir = (dir) => {
  try { execFileSync("powershell", ["-NoProfile", "-Command", `New-Item -ItemType Directory -Force -Path '${dir}' | Out-Null`], { encoding: "utf8" }); } catch { /* ignore */ }
};

(async () => {
  ensureDir(LOG_DIR);
  const logFile = path.join(LOG_DIR, `bg-playback-${Date.now()}.jsonl`);
  const appendLog = (obj) => {
    const stream = createWriteStream(logFile, { flags: "a" });
    stream.write(JSON.stringify(obj) + "\n");
    stream.end();
  };

  const fail = (reason) => {
    log(`VERDICT=FAIL :: ${typeof reason === "string" ? reason : JSON.stringify(reason)}`);
    appendLog({ verdict: "FAIL", reason, at: new Date().toISOString() });
    process.exitCode = 1;
    process.exit(0);
  };
  const incomplete = (reason) => {
    log(`VERDICT=INCOMPLETE :: ${reason}`);
    appendLog({ verdict: "INCOMPLETE", reason, at: new Date().toISOString() });
    process.exitCode = 2;
    process.exit(0);
  };
  const pass = (summary) => {
    log(`VERDICT=PASS :: ${JSON.stringify(summary)}`);
    appendLog({ verdict: "PASS", ...summary, at: new Date().toISOString() });
    process.exitCode = 0;
    process.exit(0);
  };

  // 设备可达性预检
  try {
    runAdb("get-state");
  } catch (e) {
    incomplete(`设备不可达（${SERIAL}）：${e.message}`);
    return;
  }

  // 连接 CDP
  try {
    const listResp = await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(10000) });
    const list = await listResp.json();
    const target = list.find((x) => x.type === "page" && /musicholo|localhost|3001/.test(x.url || ""));
    if (!target) incomplete(`CDP 未找到 Music Holo 页面（端口 ${PORT}）`);
    ws = new WebSocket(target.webSocketDebuggerUrl);
    ws.onopen = async () => {
      log("CDP 已连接");
      try {
        await send("Runtime.enable");
      } catch (e) { incomplete(`CDP Runtime.enable 失败：${e.message}`); return; }

      ws.onclose = () => { deviceAlive = false; };
      ws.onerror = () => { deviceAlive = false; };

      // 起播：点击首屏第一首，等待进度推进
      let playResult;
      try {
        playResult = await evalJs(`(async()=>{
          const sleep=ms=>new Promise(r=>setTimeout(r,ms));
          const rows=[...document.querySelectorAll("li[role=button]")];
          if(!rows.length) return JSON.stringify({err:"no-rows"});
          rows[0].click(); await sleep(12000);
          const s=document.querySelector('[role="slider"][aria-label="播放进度"]');
          return JSON.stringify({picked:rows[0].innerText.slice(0,36).replace(/\\n/g," | "), progress: s? Number(s.getAttribute("aria-valuenow")):-1});
        })()`);
        log(`起播结果：${playResult}`);
        if (typeof playResult === "string" && playResult.includes("err")) fail(`起播失败：${playResult}`);
      } catch (e) { fail(`起播异常：${e.message}`); return; }

      // 切后台
      try { adbShell("input", "keyevent", "KEYCODE_HOME"); } catch (e) { fail(`切后台失败：${e.message}`); return; }
      await wait(2000);

      const samples = [];
      const start = Date.now();
      let lastPos = null;
      let deviceDiedAt = null;

      const tick = async () => {
        if (!deviceAlive) { deviceDiedAt = new Date().toISOString(); incomplete(`采样期间设备/CDP 断连（${deviceDiedAt}）`); return; }
        const st = mediaSessionState();
        samples.push({ t: Math.round((Date.now() - start) / 1000), ...st });
        log(`t=${samples[samples.length - 1].t}s state=${st.st} pos=${st.pos}`);
        if (st.pos >= 0) lastPos = st.pos;
      };

      const endTime = start + DURATION_SEC * 1000;
      let nextTick = start;
      while (Date.now() < endTime && deviceAlive) {
        await tick();
        nextTick += INTERVAL_SEC * 1000;
        const delay = Math.max(0, nextTick - Date.now());
        await wait(delay);
      }

      if (!deviceAlive) { incomplete(`采样未完成，设备/CDP 断连`); return; }

      // 回前台做一次状态对齐确认（非通过必要条件，仅作证据）
      try { adbShell("input", "keyevent", "KEYCODE_HOME"); } catch { /* ignore */ }
      await wait(1500);
      const finalState = mediaSessionState();
      log(`采样结束，最终状态：${JSON.stringify(finalState)}`);

      const positions = samples.filter((s) => s.pos >= 0);
      if (positions.length < 2) fail(`采样点不足（${positions.length}），无法判定后台进度`);
      const minPos = Math.min(...positions.map((s) => s.pos));
      const maxPos = Math.max(...positions.map((s) => s.pos));
      const totalAdvanced = maxPos - minPos;
      const playingSamples = samples.filter((s) => s.st === "PLAYING").length;
      const summary = {
        durationSec: DURATION_SEC,
        intervalSec: INTERVAL_SEC,
        samples: samples.length,
        playingSamples,
        minPos, maxPos, totalAdvancedMs: totalAdvanced,
        finalState,
        playResult,
      };

      // 通过标准：在观测窗口内位置持续推进，且大部分时间处于 PLAYING
      if (totalAdvanced > 3000 && playingSamples >= samples.length * 0.6) {
        pass(summary);
      } else {
        fail({ ...summary, reason: `后台位置未持续推进（advanced=${totalAdvanced}ms, playing=${playingSamples}/${samples.length}）` });
      }
    };
  } catch (e) {
    incomplete(`CDP 连接失败：${e.message}`);
    return;
  }

  // 全局超时
  setTimeout(() => {
    if (process.exitCode === undefined) incomplete(`全局超时（${DURATION_SEC + 30}s）`);
  }, (DURATION_SEC + 30) * 1000).unref();
})();
