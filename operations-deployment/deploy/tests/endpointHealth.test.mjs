/**
 * 端点健康度 —— 选择顺序与冷却规则测试
 *
 * 规则来源：QQ 搜索备用端点 c.y.qq.com 实测稳定 HTTP 500，
 * 主端点 shc 正常。若不做冷却，每次请求都会先撞 500 再等 4~5 秒才回退，
 * 用户看到的就是「搜索转圈很久」。
 */

import {
  orderEndpoints,
  recordOutcome,
  isCoolingDown,
  pruneHealth,
  parseHealth,
  FAIL_THRESHOLD,
  BASE_COOLDOWN_MS,
  MAX_COOLDOWN_MS,
} from "../../../src/lib/adapters/endpointHealth.ts";

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = Object.is(actual, expected);
  if (ok) pass += 1;
  else {
    fail += 1;
    console.log(`  失败: ${name}\n    期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
  }
}

function ok(name, cond, detail = "") {
  if (cond) pass += 1;
  else {
    fail += 1;
    console.log(`  失败: ${name}${detail ? ` :: ${detail}` : ""}`);
  }
}

const EP = [
  { id: "qq.shc" },
  { id: "qq.c" },
  { id: "qq.backup" },
];
const ids = (list) => list.map((e) => e.id).join(",");

console.log("端点健康度 · 排序");
check("无历史时保持登记顺序", ids(orderEndpoints(EP, {})), "qq.shc,qq.c,qq.backup");

let store = {};
store = recordOutcome(store, "qq.shc", false, 1000);
check("单次失败不冷却", isCoolingDown(store, "qq.shc", 1001), false);
check("单次失败仍排第一", ids(orderEndpoints(EP, store, 1001)), "qq.shc,qq.c,qq.backup");

store = recordOutcome(store, "qq.shc", false, 2000);
check("连续失败达到阈值即冷却", isCoolingDown(store, "qq.shc", 2001), true);
check("冷却端点排到最后", ids(orderEndpoints(EP, store, 2001)), "qq.c,qq.backup,qq.shc");

console.log("端点健康度 · 冷却恢复");
check("冷却期内仍不可用", isCoolingDown(store, "qq.shc", 2000 + BASE_COOLDOWN_MS - 1), true);
check("冷却到期自动恢复可用", isCoolingDown(store, "qq.shc", 2000 + BASE_COOLDOWN_MS + 1), false);
check(
  "恢复后回到原优先级",
  ids(orderEndpoints(EP, store, 2000 + BASE_COOLDOWN_MS + 1)),
  "qq.shc,qq.c,qq.backup"
);

console.log("端点健康度 · 指数退避");
let s2 = {};
s2 = recordOutcome(s2, "x", false, 0);
s2 = recordOutcome(s2, "x", false, 0);
check("首次冷却 = BASE", s2.x.cooldownUntil, BASE_COOLDOWN_MS);
s2 = recordOutcome(s2, "x", false, 0);
check("第三次失败翻倍", s2.x.cooldownUntil, BASE_COOLDOWN_MS * 2);
s2 = recordOutcome(s2, "x", false, 0);
check("第四次再翻倍", s2.x.cooldownUntil, BASE_COOLDOWN_MS * 4);
let s3 = {};
for (let i = 0; i < 40; i += 1) s3 = recordOutcome(s3, "x", false, 0);
check("冷却封顶", s3.x.cooldownUntil, MAX_COOLDOWN_MS);

console.log("端点健康度 · 成功复位");
s2 = recordOutcome(s2, "x", true, 5000);
check("成功后失败计数清零", s2.x.fails, 0);
check("成功后冷却解除", s2.x.cooldownUntil, 0);
check("成功后记录时间", s2.x.lastOkAt, 5000);

console.log("端点健康度 · 不修改入参");
const base = recordOutcome({}, "a", false, 0);
const snapshot = JSON.stringify(base);
recordOutcome(base, "a", false, 0);
check("recordOutcome 纯函数", JSON.stringify(base), snapshot);

console.log("端点健康度 · 全部冷却时仍返回全部");
let allCool = {};
for (const ep of EP) {
  allCool = recordOutcome(allCool, ep.id, false, 0);
  allCool = recordOutcome(allCool, ep.id, false, 0);
}
check("冷却端点数量", orderEndpoints(EP, allCool, 1).length, EP.length);
check("全冷却时保持登记顺序", ids(orderEndpoints(EP, allCool, 1)), "qq.shc,qq.c,qq.backup");

console.log("端点健康度 · 裁剪与解析");
const old = recordOutcome({}, "old", true, 0);
check("超 TTL 的记录被清理", Object.keys(pruneHealth(old, 25 * 60 * 60 * 1000)).length, 0);
check("TTL 内保留", Object.keys(pruneHealth(old, 1000)).length, 1);
check("非对象解析为空", Object.keys(parseHealth([1, 2, 3])).length, 0);
const parsed = parseHealth({ a: { fails: "3", cooldownUntil: "123" }, b: "bad" });
check("合法记录保留", Object.keys(parsed).length, 1);
check("字符串数字转数值", parsed.a.fails, 3);
check("阈值常量", FAIL_THRESHOLD, 2);

console.log(`\n端点健康度: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
