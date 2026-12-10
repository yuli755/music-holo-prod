/**
 * 目录持久缓存 —— TTL、裁剪与存储语义测试
 *
 * 关键约束：目录缓存必须能「断网时展示上次结果」，同时不能挤占
 * 收藏/歌单/历史的 localStorage 配额，所以既有条数上限也有字节预算。
 */

import {
  cacheKey,
  readEntry,
  writeEntry,
  pruneStore,
  parseStore,
  readCached,
  writeCached,
  flushCatalogCache,
  clearCatalogCache,
  resetCatalogCacheMemory,
  FRESH_MS,
  STALE_MS,
  MAX_ENTRIES_PER_PLATFORM,
  MAX_TOTAL_BYTES,
  CATALOG_CACHE_KEY,
} from "../../../src/lib/catalogCache.ts";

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

const H = 60 * 60 * 1000;

console.log("目录缓存 · 键");
check("键格式", cacheKey("netease", "search", "周杰伦"), "netease|search|周杰伦");
check("无参数键", cacheKey("qq", "charts"), "qq|charts|");

console.log("目录缓存 · TTL");
let store = {};
store = writeEntry(store, { platform: "netease", op: "search", key: "k1", data: { songs: [1, 2] } }, 1000);
check("刚写入即可读", readEntry(store, "k1", 1000)?.data.songs.length, 2);
check("新鲜期内标记 fresh", readEntry(store, "k1", 1000 + FRESH_MS - 1)?.fresh, true);
check("超过新鲜期为陈旧但仍可用", readEntry(store, "k1", 1000 + FRESH_MS + 1)?.fresh, false);
ok("陈旧期边界前仍可读", readEntry(store, "k1", 1000 + STALE_MS - 1) !== null);
check("超过陈旧期视为不存在", readEntry(store, "k1", 1000 + STALE_MS + 1), null);
check("不存在的键", readEntry(store, "missing", 1000), null);
check("年龄计算", readEntry(store, "k1", 1000 + 5000)?.ageMs, 5000);

console.log("目录缓存 · 版本作废");
const badVersion = { k: { t: 1000, v: 2, platform: "netease", op: "search", size: 1, data: {} } };
check("非 v1 条目不可读", readEntry(badVersion, "k", 1000), null);

console.log("目录缓存 · 每平台条数上限");
let big = {};
for (let i = 0; i < MAX_ENTRIES_PER_PLATFORM + 20; i += 1) {
  big = writeEntry(big, { platform: "netease", op: "search", key: `n${i}`, data: { i } }, 1000 + i);
}
const neCount = Object.values(big).filter((e) => e.platform === "netease").length;
check("网易云条目数不超过上限", neCount, MAX_ENTRIES_PER_PLATFORM);
ok("保留的是最新条目", "n" + (MAX_ENTRIES_PER_PLATFORM + 19) in big);
ok("最旧条目被裁掉", !("n0" in big));

console.log("目录缓存 · 平台隔离");
let mixed = {};
mixed = writeEntry(mixed, { platform: "netease", op: "search", key: "a", data: 1 }, 1000);
mixed = writeEntry(mixed, { platform: "qq", op: "search", key: "b", data: 2 }, 1000);
check("两个平台各自保留", Object.keys(mixed).length, 2);

console.log("目录缓存 · 字节预算");
const chunk = "x".repeat(100_000);
let heavy = {};
for (let i = 0; i < 30; i += 1) {
  heavy = writeEntry(heavy, { platform: "netease", op: "search", key: `h${i}`, data: chunk }, 1000 + i);
}
const total = Object.values(heavy).reduce((sum, e) => sum + e.size, 0);
ok("总量不超过预算", total <= MAX_TOTAL_BYTES, `实际 ${total}`);
ok("最旧的重条目被丢弃", !("h0" in heavy));
ok("最新的仍在", "h29" in heavy);

console.log("目录缓存 · 过期清理");
let stale = {};
stale = writeEntry(stale, { platform: "netease", op: "search", key: "old", data: 1 }, 0);
stale = writeEntry(stale, { platform: "netease", op: "search", key: "new", data: 2 }, STALE_MS + 10);
const pruned = pruneStore(stale, STALE_MS + 20);
ok("过期条目被清理", !("old" in pruned));
ok("有效条目保留", "new" in pruned);

console.log("目录缓存 · 不修改入参");
const base = writeEntry({}, { platform: "netease", op: "search", key: "x", data: 1 }, 1000);
const snapshot = JSON.stringify(base);
writeEntry(base, { platform: "netease", op: "search", key: "y", data: 2 }, 1001);
check("writeEntry 纯函数", JSON.stringify(base), snapshot);

console.log("目录缓存 · 宽容解析");
check("非对象返回空", Object.keys(parseStore(null)).length, 0);
check("数组返回空", Object.keys(parseStore([1])).length, 0);
const parsed = parseStore({
  good: { t: 5, v: 1, platform: "qq", op: "search", size: "10", data: { a: 1 } },
  bad: { t: 0, v: 1 },
  wrongVersion: { t: 5, v: 3 },
});
check("只保留合法条目", Object.keys(parsed).length, 1);
check("size 字符串转数字", parsed.good.size, 10);

console.log("目录缓存 · 存储接线（内存即时 + 落盘防抖）");
class FakeStorage {
  constructor() { this.map = new Map(); }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, value); }
  removeItem(key) { this.map.delete(key); }
}
const storage = new FakeStorage();
resetCatalogCacheMemory();
writeCached({ platform: "netease", op: "search", key: "k", data: { songs: [1] } }, storage);
ok("内存镜像立即可读", readCached("k", Date.now(), storage) !== null);
check("防抖期间尚未落盘", storage.map.has(CATALOG_CACHE_KEY), false);
flushCatalogCache(storage);
ok("flush 后已落盘", storage.map.has(CATALOG_CACHE_KEY));
ok("落盘内容可解析", JSON.parse(storage.map.get(CATALOG_CACHE_KEY)).k.data.songs.length === 1);
clearCatalogCache(storage);
check("清空后内存为空", readCached("k", Date.now(), storage), null);
check("清空后存储移除", storage.map.has(CATALOG_CACHE_KEY), false);
// 清空后即使旧定时器已排程也不能把数据写回（clear 内部会取消定时器）
writeCached({ platform: "qq", op: "search", key: "q", data: { x: 1 } }, storage);
clearCatalogCache(storage);
flushCatalogCache(storage);
check("清空后不会被写回", storage.map.has(CATALOG_CACHE_KEY), false);

console.log(`\n目录缓存: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
