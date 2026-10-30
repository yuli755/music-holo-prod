let passed = 0;
let failed = 0;

export function check(name, actual, expected) {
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

export function finish() {
  console.log(`\n结果: ${passed} 通过 / ${failed} 失败`);
  if (failed > 0) {
    console.log("测试失败 —— 按 TDD 应先让实现满足这些期望。");
    process.exit(1);
  }
}
