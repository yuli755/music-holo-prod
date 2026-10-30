/**
 * 恢复播放 seek 决策的单元测试（零依赖，直接 node 运行）。
 *
 * 背景（真机 bug 复盘 2026-10-22）：
 *   播放器卡在 133 秒：主音频 currentTime=133，但 buffered 只有 [0,4] 秒。
 *   播放头落在一片没有任何数据的区域，浏览器只能永远等缓冲，
 *   随后 paused 又变回 true。用户点播放键也无效。
 *
 *   根因是恢复播放的 seek 缺少「seek 完成确认 + 重新起播」：
 *   playUrl 里把 seek 挂在 a.oncanplay 上，但
 *     - oncanplay 只派发一次，seek 之后若流没跟上，没有任何人复查
 *     - a.play() 是在 seek 之前调用并已 resolve，seek 后没人再推一把
 *     - 并且直接赋值 a.oncanplay 会覆盖 ensureAudio 里那个负责清除
 *       reconnectRef 标记的处理器（副作用泄漏）
 *
 * 这份测试只针对「决策函数」——给定媒体当前状态，判断该做什么。
 * 纯函数，不需要浏览器，因此可以在 CI/本地直接跑。
 */
import { decideResumeAction } from "../../../shared-web-app/src/lib/mediaSeek.ts";

let passed = 0;
let failed = 0;

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}`);
    console.log(`        期望 ${JSON.stringify(expected)}`);
    console.log(`        实际 ${JSON.stringify(actual)}`);
  }
}

console.log("decideResumeAction —— 恢复播放的 seek 决策\n");

/* ---- 1. 数据已覆盖目标位置：只需直接 seek，不需要重载 ---- */
check(
  "已缓冲到目标之后 -> seek",
  decideResumeAction({ readyState: 4, currentTime: 0, target: 133, buffered: [[0, 210]] }),
  { action: "seek", reason: "buffered-covers-target" }
);

check(
  "缓冲区间正好覆盖目标 -> seek",
  decideResumeAction({ readyState: 4, currentTime: 0, target: 100, buffered: [[0, 100]] }),
  { action: "seek", reason: "buffered-covers-target" }
);

/* ---- 2. 元数据未就绪：必须等，不能 seek ---- */
check(
  "readyState=0 无元数据 -> wait",
  decideResumeAction({ readyState: 0, currentTime: 0, target: 133, buffered: [] }),
  { action: "wait", reason: "no-metadata" }
);

check(
  "readyState=1 仅元数据 -> wait",
  decideResumeAction({ readyState: 1, currentTime: 0, target: 133, buffered: [] }),
  { action: "wait", reason: "no-seekable-data" }
);

/* ---- 3. 目标为 0 / 负数：不需要恢复，直接播 ---- */
check(
  "目标为 0 -> play",
  decideResumeAction({ readyState: 4, currentTime: 0, target: 0, buffered: [[0, 60]] }),
  { action: "play", reason: "no-resume-needed" }
);

check(
  "目标为负 -> play",
  decideResumeAction({ readyState: 2, currentTime: 0, target: -5, buffered: [] }),
  { action: "play", reason: "no-resume-needed" }
);

/* ---- 4. 核心 bug 场景：目标超出已缓冲范围 ---- */
check(
  "目标未被缓冲覆盖 -> seek-then-replay（本次修复的关键）",
  decideResumeAction({ readyState: 2, currentTime: 0, target: 133, buffered: [[0, 4]] }),
  { action: "seek-then-replay", reason: "target-not-buffered" }
);

check(
  "缓冲为空但可 seek -> seek-then-replay",
  decideResumeAction({ readyState: 2, currentTime: 0, target: 60, buffered: [] }),
  { action: "seek-then-replay", reason: "target-not-buffered" }
);

/* ---- 5. 已经在目标位置：不要重复 seek（避免打断正在恢复的流） ---- */
check(
  "已在目标位置且播放中 -> play",
  decideResumeAction({ readyState: 4, currentTime: 133, target: 133, buffered: [[0, 210]] }),
  { action: "play", reason: "already-at-target" }
);

check(
  "已接近目标（<1s 偏差）-> play",
  decideResumeAction({ readyState: 4, currentTime: 133.4, target: 133, buffered: [[0, 210]] }),
  { action: "play", reason: "already-at-target" }
);

/* ---- 6. seek 之后复查：seek 失败必须能被发现 ---- */
check(
  "seek 后仍未到位 -> seek-failed（需要重载兜底）",
  decideResumeAction({ readyState: 2, currentTime: 0, target: 133, buffered: [[0, 4]], seekIssued: true }),
  { action: "reload", reason: "seek-ineffective" }
);

console.log(`\n结果: ${passed} 通过 / ${failed} 失败`);
if (failed > 0) {
  console.log("测试失败 —— 按 TDD 应先让实现满足这些期望。");
  process.exit(1);
}
