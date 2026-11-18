/**
 * 播放心跳单元测试。
 *
 * 心跳存在的理由：无线 ADB 在锁屏时会被 WiFi 省电断开，锁屏瞬间读不到状态。
 * 让应用自己在播放推进时写下「位置 + 墙钟时间 + 可见性」，重连后回读即可
 * 判断后台/锁屏期间播放是否真的在继续。
 */
const store = new Map();
globalThis.window = {
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  },
};
globalThis.document = { visibilityState: "visible" };

const {
  PLAYBACK_HEARTBEAT_KEY,
  savePlaybackHeartbeat,
  loadPlaybackHeartbeat,
  heartbeatAdvanced,
  resetHeartbeatThrottle,
  resolveResumeSeconds,
} = await import("../../../src/lib/playbackHeartbeat.ts");

let passed = 0;
let failed = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name}`); console.log(`        expected ${JSON.stringify(expected)}`); console.log(`        actual   ${JSON.stringify(actual)}`); }
}

console.log("playback heartbeat\n");

check("no heartbeat before any playback", loadPlaybackHeartbeat(), null);

savePlaybackHeartbeat("谁的错", 12.7);
const first = loadPlaybackHeartbeat();
check("records title", first?.title, "谁的错");
check("floors position to whole seconds", first?.positionSec, 12);
check("records wall clock", Number.isFinite(first?.wallClockMs) && first.wallClockMs > 0, true);
check("marks foreground visibility", first?.visible, true);

// 节流：同一窗口内的二次写入不覆盖，避免每个 progress 事件都触碰 localStorage
savePlaybackHeartbeat("谁的错", 13.9);
check("throttles rapid writes", loadPlaybackHeartbeat()?.positionSec, 12);

// 空标题与非法位置都应被拒绝，不污染已有心跳
resetHeartbeatThrottle();
savePlaybackHeartbeat("", 99);
savePlaybackHeartbeat("谁的错", Number.NaN);
savePlaybackHeartbeat("谁的错", -5);
check("rejects invalid input", loadPlaybackHeartbeat()?.positionSec, 12);

// 锁屏/后台：visibilityState 为 hidden 时心跳记录为不可见，
// 这正是「锁屏期间仍在推进」的判据。
globalThis.document.visibilityState = "hidden";
resetHeartbeatThrottle();
savePlaybackHeartbeat("谁的错", 140.2);
const locked = loadPlaybackHeartbeat();
check("advances position while hidden", locked?.positionSec, 140);
check("marks background visibility", locked?.visible, false);

// 连续性判定：位置增长与墙钟流逝相当 => 播放未中断
const t0 = 1_700_000_000_000;
check(
  "detects continuous background playback",
  heartbeatAdvanced(
    { title: "谁的错", positionSec: 10, wallClockMs: t0, visible: false },
    { title: "谁的错", positionSec: 70, wallClockMs: t0 + 60_000, visible: false }
  ),
  true
);
check(
  "detects stalled playback",
  heartbeatAdvanced(
    { title: "谁的错", positionSec: 10, wallClockMs: t0, visible: false },
    { title: "谁的错", positionSec: 11, wallClockMs: t0 + 60_000, visible: false }
  ),
  false
);
check(
  "rejects comparison across different tracks",
  heartbeatAdvanced(
    { title: "谁的错", positionSec: 10, wallClockMs: t0, visible: false },
    { title: "另一首", positionSec: 70, wallClockMs: t0 + 60_000, visible: false }
  ),
  false
);
check(
  "tolerates small buffering jitter",
  heartbeatAdvanced(
    { title: "谁的错", positionSec: 10, wallClockMs: t0, visible: false },
    { title: "谁的错", positionSec: 68, wallClockMs: t0 + 60_000, visible: false }
  ),
  true
);

// 续播位置：心跳比「隐藏时写下的进度快照」更新。
// 真机 2026-11-18：进度记的是上一首（合唱版 105s），崩溃时实际在播伴奏 5s，
// 标题对不上导致恢复直接放弃续播。心跳跟着当前曲目走，应优先采用。
check(
  "prefers fresh heartbeat over stale progress",
  resolveResumeSeconds(
    "甲乙丙丁 (你我怎么两清伴奏)",
    210,
    { title: "甲乙丙丁 (你我怎么两清伴奏)", positionSec: 5, wallClockMs: 1, visible: false },
    105
  ),
  5
);
check(
  "falls back to saved progress when heartbeat is another track",
  resolveResumeSeconds(
    "甲乙丙丁 (你我怎么两清伴奏)",
    210,
    { title: "甲乙丙丁 (合唱版)", positionSec: 5, wallClockMs: 1, visible: false },
    105
  ),
  105
);
check(
  "returns 0 when neither source matches",
  resolveResumeSeconds("另一首", 210, null, 0),
  0
);
check(
  "drops resume point that is nearly the end",
  resolveResumeSeconds("甲乙丙丁", 210, { title: "甲乙丙丁", positionSec: 205, wallClockMs: 1, visible: false }, 0),
  0
);
check(
  "returns 0 without a track name",
  resolveResumeSeconds("", 210, { title: "", positionSec: 9, wallClockMs: 1, visible: false }, 9),
  0
);

// 回读损坏数据不应抛错
store.set(PLAYBACK_HEARTBEAT_KEY, "{not json");
check("tolerates corrupted payload", loadPlaybackHeartbeat(), null);

console.log(`\n结果: ${passed} 通过 / ${failed} 失败`);
if (failed) process.exit(1);
