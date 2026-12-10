/**
 * 曲目元数据审计与补全 —— 规则测试
 *
 * 背景：缺时长会让「体积↔时长」校验直接跳过（少一道防错播的闸），
 * 缺歌手会让跨平台换源把翻唱当成原唱。所以审计标准必须是硬的。
 */

import {
  auditTrack,
  mergeTrack,
  backfillTrack,
  ensurePlayableTrack,
  hasNativeId,
} from "../../../src/lib/trackNormalize.ts";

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

const full = {
  id: "5257138",
  platformId: "netease",
  name: "屋顶",
  artists: [{ name: "周杰伦" }],
  album: { id: "1", name: "叶惠美" },
  duration: 263,
  picUrl: "https://x/a.jpg",
  nativeParams: { songmid: "5257138" },
};

console.log("元数据审计 · 完整曲目");
const fullAudit = auditTrack(full);
ok("完整曲目通过审计", fullAudit.ok);
check("无缺失字段", fullAudit.missing.length, 0);

console.log("元数据审计 · 缺字段");
check("空对象缺四项", auditTrack({}).missing.length, 4);
check("缺时长", auditTrack({ ...full, duration: 0 }).missing.join(","), "duration");
check("缺歌手", auditTrack({ ...full, artists: [] }).missing.join(","), "artist");
check("空歌手名同样算缺", auditTrack({ ...full, artists: [{ name: "  " }] }).missing.join(","), "artist");
check("缺曲名", auditTrack({ ...full, name: "" }).missing.join(","), "name");
check("null 输入", auditTrack(null).missing.length, 4);

console.log("元数据审计 · 原生 ID");
ok("netease songmid 可用", hasNativeId(full));
ok("顶层 id 兜底", hasNativeId({ ...full, nativeParams: {} }));
ok("qq 缺 songmid 但有顶层 id", hasNativeId({ ...full, platformId: "qq", nativeParams: {} }));
ok("kugou hash 可用", hasNativeId({ ...full, platformId: "kugou", nativeParams: { hash: "ABC" } }));
ok("全部为空不可用", !hasNativeId({ id: "", platformId: "qq", name: "x", artists: [] }));

console.log("元数据合并 · 只补空字段");
const merged = mergeTrack(
  { ...full, duration: 0, artists: [], album: undefined },
  { duration: 200, artists: [{ name: "补全歌手" }], album: { id: "9", name: "补全专辑" } }
);
check("空时长被补", merged.duration, 200);
check("空歌手被补", merged.artists[0].name, "补全歌手");
check("空专辑被补", merged.album.name, "补全专辑");
const notOverwritten = mergeTrack(full, { duration: 999, name: "错误名" });
check("已有时长不被覆盖", notOverwritten.duration, 263);
check("已有曲名不被覆盖", notOverwritten.name, "屋顶");
const paramsMerged = mergeTrack(
  { ...full, nativeParams: { songmid: "1" } },
  { nativeParams: { extra: "x" } }
);
check("原生参数合并保留原值", paramsMerged.nativeParams.songmid, "1");
check("原生参数合并加入新值", paramsMerged.nativeParams.extra, "x");

console.log("元数据补全 · 回查");
let calls = 0;
const fetcher = async () => {
  calls += 1;
  return { name: "屋顶", artist: "周杰伦/温岚", duration: 263 };
};

const noNeed = await backfillTrack(full, fetcher);
check("完整曲目不发请求", calls, 0);
ok("完整曲目标记未补全", noNeed.patched === false);

const broken = { ...full, duration: 0, artists: [] };
const fixed = await backfillTrack(broken, fetcher);
check("缺字段时回查一次", calls, 1);
ok("标记为已补全", fixed.patched);
check("时长补回", fixed.track.duration, 263);
check("多歌手拆分", fixed.track.artists.length, 2);
ok("补全后通过审计", fixed.audit.ok);

const noData = await backfillTrack(broken, async () => null);
ok("回查无数据不抛错", noData.patched === false);
check("回查无数据保持原样", noData.track.duration, 0);

const throwing = await backfillTrack(broken, async () => {
  throw new Error("网络挂了");
});
ok("回查异常被吞掉", throwing.patched === false);

console.log("元数据补全 · 非网易云不回查");
let otherCalls = 0;
await backfillTrack(
  { ...full, platformId: "qq", duration: 0 },
  async () => {
    otherCalls += 1;
    return null;
  }
);
check("回查函数由调用方决定是否触发", otherCalls, 1);

console.log("元数据补全 · 播放链入口");
const entry = await ensurePlayableTrack(full, fetcher);
ok("完整曲目直接返回", entry.audit.ok);
check("补全后曲名保持", entry.track.name, "屋顶");

console.log(`\n元数据补全: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
