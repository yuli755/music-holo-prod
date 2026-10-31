/**
 * 多候选音源策略单元测试：验证候选保留与 URL 排除语义。
 * 不触发网络，只覆盖恢复链路依赖的纯决策行为。
 */
import { sizeMatchesDuration } from "../../../src/lib/identity.ts";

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

console.log(`\n结果: ${passed} 通过 / ${failed} 失败`);
if (failed) process.exit(1);
