/**
 * 多候选音源与恢复策略单元测试。
 * 覆盖候选内容校验和恢复 seek 决策，避免把网络/真机依赖混进 CI。
 */
import { sizeMatchesDuration } from "../../../src/lib/identity.ts";
import { decideResumeAction } from "../../../src/lib/mediaSeek.ts";

let passed = 0;
let failed = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name}`); console.log(`        expected ${JSON.stringify(expected)}`); console.log(`        actual   ${JSON.stringify(actual)}`); }
}

console.log("source fallback validation\n");
check("reject clearly mismatched MP3 duration", sizeMatchesDuration(320 * 125 * 20, "https://cdn.example/a.mp3", 180, "audio/mpeg").ok, false);
check("accept matching 320k MP3 duration", sizeMatchesDuration(320 * 125 * 180, "https://cdn.example/a.mp3", 180, "audio/mpeg").ok, true);
check("allow FLAC without CBR heuristic", sizeMatchesDuration(200000, "https://cdn.example/a.flac", 180, "audio/flac").ok, true);
check("recover from an unbuffered position with replay", decideResumeAction({ readyState: 2, currentTime: 0, target: 133, buffered: [[0, 4]] }), { action: "seek-then-replay", reason: "target-not-buffered" });
check("reload when seek did not take effect", decideResumeAction({ readyState: 2, currentTime: 0, target: 133, buffered: [[0, 4]], seekIssued: true }), { action: "reload", reason: "seek-ineffective" });

console.log(`\n结果: ${passed} 通过 / ${failed} 失败`);
if (failed) process.exit(1);
