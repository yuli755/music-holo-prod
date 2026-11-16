/**
 * 队列去重 —— 纯函数测试
 *
 * 规则：同一 (平台, 原生ID) 只保留首次出现；跨平台同名 / 同平台不同版本
 * 都属于合法曲目，必须保留。列表顺序必须稳定（DJ 排队顺序是用户意图）。
 */

import { dedupeQueue, pickFreshTracks } from "../../../src/lib/queueUtils.ts";

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) pass += 1;
  else {
    fail += 1;
    console.log(`  失败: ${name}\n    期望 ${JSON.stringify(expected)}\n    实际 ${JSON.stringify(actual)}`);
  }
}

const t = (platformId, id, name = id) => ({ platformId, id, name });

console.log("去重规则");

check("空队列无变化", dedupeQueue([]), { list: [], removed: 0 });

const dupes = [t("netease", "1"), t("netease", "2"), t("netease", "1"), t("qq", "1")];
check(
  "同平台同 ID 保留首次出现",
  dedupeQueue(dupes).list.map((x) => `${x.platformId}:${x.id}`),
  ["netease:1", "netease:2", "qq:1"]
);
check("移除数量正确", dedupeQueue(dupes).removed, 1);

check(
  "跨平台同 ID 视为不同曲目",
  dedupeQueue([t("netease", "9"), t("qq", "9"), t("kugou", "9")]).removed,
  0
);

check(
  "同平台同 ID 但不同版本名仍去重（ID 相同即同一首）",
  dedupeQueue([t("netease", "7", "歌名"), t("netease", "7", "歌名 (Live)")]).removed,
  1
);

check(
  "顺序保持不变",
  dedupeQueue([t("netease", "3"), t("netease", "1"), t("netease", "3")]).list.map((x) => x.id),
  ["3", "1"]
);

check("全部重复时只留一首", dedupeQueue([t("netease", "5"), t("netease", "5"), t("netease", "5")]).list.length, 1);

const many = Array.from({ length: 50 }, (_, i) => t("netease", String(i % 10)));
check("批量去重数量", dedupeQueue(many).removed, 40);
check("批量去重后长度", dedupeQueue(many).list.length, 10);

console.log("自动续播候选筛选");

check(
  "排除队列中已有曲目",
  pickFreshTracks([t("netease", "1"), t("netease", "2")], [t("netease", "1")]).map((x) => x.id),
  ["2"]
);
check("跨平台同 ID 不互斥", pickFreshTracks([t("qq", "1")], [t("netease", "1")]).length, 1);
check("候选内部去重", pickFreshTracks([t("netease", "3"), t("netease", "3")], []).length, 1);
check("限制数量", pickFreshTracks([t("netease", "1"), t("netease", "2"), t("netease", "3"), t("netease", "4")], [], 3).length, 3);
check("候选顺序保持", pickFreshTracks([t("netease", "9"), t("netease", "8")], []).map((x) => x.id), ["9", "8"]);
check("全部已存在则返回空", pickFreshTracks([t("netease", "1")], [t("netease", "1")]).length, 0);

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
