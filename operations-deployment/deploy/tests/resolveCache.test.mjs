/**
 * 解析结果短期缓存 —— TTL 与淘汰测试
 *
 * 关键约束：直链有效期约 20~30 分钟，缓存只能吃「前 8 分钟」这一个安全窗口，
 * 否则用户会听到 MEDIA_ERR_SRC_NOT_SUPPORTED，比慢一秒更难排查。
 */

import {
  resolveCacheKey,
  readResolveCache,
  writeResolveCache,
  parseResolveCache,
  RESOLVE_CACHE_TTL_MS,
  RESOLVE_CACHE_MAX,
} from "../../../src/lib/resolveCache.ts";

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

const result = { url: "https://x/a.mp3?sig=1", quality: "320k", sourceName: "星海", engine: "public-direct", probed: true };

console.log("解析缓存 · 键");
check("完整键", resolveCacheKey("netease", "5257138", "320k", 7, "single"), "netease|5257138|320k|7|single");
check("默认键", resolveCacheKey("netease", "5257138", "320k"), "netease|5257138|320k|auto|auto");

console.log("解析缓存 · TTL");
let store = writeResolveCache({}, "k1", result, 1000);
check("刚写入可读", readResolveCache(store, "k1", 1000)?.data.url, result.url);
ok("TTL 内可读", readResolveCache(store, "k1", 1000 + RESOLVE_CACHE_TTL_MS - 1) !== null);
check("超过 TTL 失效", readResolveCache(store, "k1", 1000 + RESOLVE_CACHE_TTL_MS + 1), null);
check("年龄计算", readResolveCache(store, "k1", 1000 + 5000)?.ageMs, 5000);

console.log("解析缓存 · 只缓存可播放结果");
const noUrl = writeResolveCache({}, "bad", { url: "" }, 1000);
check("空 URL 不入缓存", Object.keys(noUrl).length, 0);

console.log("解析缓存 · 容量与淘汰");
let many = {};
for (let i = 0; i < RESOLVE_CACHE_MAX + 10; i += 1) {
  many = writeResolveCache(many, `k${i}`, { ...result, url: `https://x/${i}.mp3` }, 1000 + i);
}
check("容量上限", Object.keys(many).length, RESOLVE_CACHE_MAX);
ok("最新保留", `k${RESOLVE_CACHE_MAX + 9}` in many);
ok("最旧淘汰", !("k0" in many));

console.log("解析缓存 · 过期清理");
let mixed = writeResolveCache({}, "old", result, 0);
mixed = writeResolveCache(mixed, "fresh", result, RESOLVE_CACHE_TTL_MS + 10);
ok("写入时清理过期条目", !("old" in mixed));
ok("有效条目保留", "fresh" in mixed);

console.log("解析缓存 · 宽容解析");
check("非对象", Object.keys(parseResolveCache(null)).length, 0);
check("数组", Object.keys(parseResolveCache([])).length, 0);
const parsed = parseResolveCache({
  good: { t: 5, data: { url: "https://x/a.mp3", quality: "320k" } },
  bad: { t: 5, data: { url: "" } },
  worse: { t: 5, data: {} },
});
check("只保留合法条目", Object.keys(parsed).length, 1);
check("保留 URL", parsed.good.data.url, "https://x/a.mp3");

console.log("解析缓存 · 不修改入参");
const base = writeResolveCache({}, "x", result, 1000);
const snapshot = JSON.stringify(base);
writeResolveCache(base, "y", result, 1001);
check("writeResolveCache 纯函数", JSON.stringify(base), snapshot);

console.log(`\n解析缓存: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
