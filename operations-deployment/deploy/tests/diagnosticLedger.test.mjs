/**
 * 端侧诊断账本 —— 纯函数与存储语义测试
 *
 * 事故教训（见项目经验总结第三节 A）：跨层传递禁止丢弃结构化字段；
 * 诊断同理，记录必须能回答「哪个端点、失败几次、错误是什么」，
 * 同时绝不能把带签名的 URL 导出出去。
 */

import {
  normalizeEntry,
  pushEntry,
  parseLedger,
  summarize,
  exportLedger,
  sanitizeDiagText,
  readLedger,
  writeLedger,
  recordDiagnostic,
  clearLedger,
  measureDiagnostic,
  DIAGNOSTIC_LIMIT,
  DIAGNOSTIC_STORAGE_KEY,
} from "../../../src/lib/diagnosticLedger.ts";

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

class FakeStorage {
  constructor() {
    this.map = new Map();
    this.throwOnSet = false;
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    if (this.throwOnSet) throw new Error("QuotaExceededError");
    this.map.set(key, value);
  }
  removeItem(key) {
    this.map.delete(key);
  }
}

console.log("诊断账本 · 文本清洗");
ok(
  "URL 查询串被去掉",
  sanitizeDiagText("fetch failed: https://x.test/a.mp3?vuutv=secret&x=1") === "fetch failed: https://x.test/a.mp3",
  sanitizeDiagText("fetch failed: https://x.test/a.mp3?vuutv=secret&x=1")
);
ok("令牌参数被打码", sanitizeDiagText("bad token=abc123 here").includes("token=***"));
ok("超长文本被截断", sanitizeDiagText("x".repeat(500)).endsWith("…"));
check("空值返回空串", sanitizeDiagText(null), "");
check("非字符串被转换", sanitizeDiagText(42), "42");

console.log("诊断账本 · 规范化");
const e1 = normalizeEntry({ scope: "catalog", op: "netease.search", ok: true, ms: 12.6 }, 1000);
check("时间戳使用传入值", e1.t, 1000);
check("耗时四舍五入", e1.ms, 13);
ok("ok 字段为布尔", e1.ok === true);
ok("无状态码时不写字段", !("status" in e1));
const e2 = normalizeEntry({ scope: "channel", op: "gd.320", ok: false, status: "503", error: "HTTP 503" });
check("状态码字符串转数字", e2.status, 503);
check("错误摘要被保留", e2.error, "HTTP 503");
const e3 = normalizeEntry({ scope: "resolve", op: "", ok: false });
check("空 op 兜底", e3.op, "unknown");
const e4 = normalizeEntry({ scope: "resolve", op: "x", ok: true, ms: -50 });
check("负耗时归零", e4.ms, 0);

console.log("诊断账本 · 环形缓冲");
let list = [];
for (let i = 0; i < DIAGNOSTIC_LIMIT + 5; i += 1) {
  list = pushEntry(list, normalizeEntry({ scope: "catalog", op: `op${i}`, ok: true, ms: i }), DIAGNOSTIC_LIMIT);
}
check("容量上限", list.length, DIAGNOSTIC_LIMIT);
check("丢最旧留最新", list[list.length - 1].op, `op${DIAGNOSTIC_LIMIT + 4}`);
check("最旧一条是 op5", list[0].op, "op5");
const src = [normalizeEntry({ scope: "catalog", op: "a", ok: true })];
const pushed = pushEntry(src, normalizeEntry({ scope: "catalog", op: "b", ok: true }));
check("pushEntry 不修改入参", src.length, 1);
check("pushEntry 返回新数组", pushed.length, 2);

console.log("诊断账本 · 解析脏数据");
check("非数组返回空", parseLedger({}).length, 0);
check("非法 scope 被丢弃", parseLedger([{ scope: "hack", op: "x", ok: true }]).length, 0);
check("缺 op 被丢弃", parseLedger([{ scope: "catalog", op: "", ok: true }]).length, 0);
const parsed = parseLedger([{ scope: "catalog", op: "a", ok: 1, ms: "9", status: "200" }]);
check("合法记录保留", parsed.length, 1);
check("宽松布尔转真", parsed[0].ok, false);
check("字符串耗时转数字", parsed[0].ms, 9);

console.log("诊断账本 · 汇总");
const rows = summarize([
  normalizeEntry({ scope: "catalog", op: "netease.search", ok: true, ms: 100 }, 1),
  normalizeEntry({ scope: "catalog", op: "netease.search", ok: false, ms: 300, error: "HTTP 500" }, 2),
  normalizeEntry({ scope: "catalog", op: "netease.search", ok: false, ms: 200, error: "HTTP 500" }, 3),
  normalizeEntry({ scope: "channel", op: "gd.740", ok: false, ms: 900, error: "HTTP 503" }, 4),
]);
check("分组数", rows.length, 2);
const ne = rows.find((r) => r.op === "netease.search");
check("总数", ne.total, 3);
check("成功数", ne.ok, 1);
check("成功率", ne.rate, "33%");
check("平均耗时", ne.avgMs, 200);
check("最大耗时", ne.maxMs, 300);
check("错误去重", ne.errors.length, 1);
const gd = rows.find((r) => r.op === "gd.740");
check("单条失败率", gd.rate, "0%");

console.log("诊断账本 · 导出");
const exported = JSON.parse(
  exportLedger(rows.length ? [normalizeEntry({ scope: "catalog", op: "a", ok: true })] : [], {
    appVersion: "1.0.0",
    platform: "android",
  })
);
check("版本字段", exported.version, 1);
check("应用版本透传", exported.appVersion, "1.0.0");
check("平台透传", exported.platform, "android");
ok("含汇总", Array.isArray(exported.summary));
ok("不含原始 URL 参数", !JSON.stringify(exported).includes("vuutv="));

console.log("诊断账本 · 存储接线");
const storage = new FakeStorage();
check("空存储读出空数组", readLedger(storage).length, 0);
recordDiagnostic({ scope: "catalog", op: "netease.search", ok: true, ms: 10 }, storage);
check("记录后可读回", readLedger(storage).length, 1);
check("存储键正确", storage.map.has(DIAGNOSTIC_STORAGE_KEY), true);
storage.map.set(DIAGNOSTIC_STORAGE_KEY, "{坏 JSON");
check("坏 JSON 读出空数组", readLedger(storage).length, 0);
storage.map.set(DIAGNOSTIC_STORAGE_KEY, "null");
check("null 读出空数组", readLedger(storage).length, 0);
clearLedger(storage);
check("清空后无记录", readLedger(storage).length, 0);
storage.throwOnSet = true;
ok("配额不足时写入失败但不抛", writeLedger([normalizeEntry({ scope: "catalog", op: "a", ok: true })], storage) === false);
recordDiagnostic({ scope: "catalog", op: "a", ok: true }, storage);
ok("recordDiagnostic 吞掉存储异常", true);
storage.throwOnSet = false;
check("无 storage 时 readLedger 返回空", readLedger(null).length, 0);

console.log("诊断账本 · 计时包装");
const s2 = new FakeStorage();
const value = await measureDiagnostic("resolve", "probe", async () => "ok", (v) => ({ ok: v === "ok" }), s2);
check("返回值透传", value, "ok");
const recorded = readLedger(s2);
check("记了一条", recorded.length, 1);
check("分类结果为成功", recorded[0].ok, true);

const s3 = new FakeStorage();
let thrown = null;
try {
  await measureDiagnostic("resolve", "boom", async () => { throw new Error("upstream timeout"); }, undefined, s3);
} catch (err) {
  thrown = err;
}
ok("异常继续抛出", thrown instanceof Error && thrown.message === "upstream timeout");
const failedRow = readLedger(s3)[0];
check("异常也被记录", failedRow.ok, false);
check("异常摘要入库", failedRow.error, "upstream timeout");

console.log(`\n诊断账本: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
