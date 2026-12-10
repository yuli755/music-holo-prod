/**
 * 同曲匹配打分 —— 错播防线的规则测试
 *
 * 每条规则都对应一次真实的错播风险：换成别的歌、换成 Live/伴奏版、
 * 用翻唱冒充原唱。这里的断言即产品底线。
 */

import {
  normalizeTitle,
  versionTags,
  artistSet,
  scoreCandidate,
  MATCH_THRESHOLD,
} from "../../../src/lib/matchScore.ts";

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

const src = { id: "1", platform: "qq", name: "晴天", artist: "周杰伦", album: "", duration: 269, picUrl: "", nativeParams: {} };

const track = (name, artists, duration = 269) => ({
  id: "9",
  platformId: "netease",
  name,
  artists: artists.map((n) => ({ name: n })),
  duration,
  nativeParams: { songmid: "9" },
});

console.log("匹配打分 · 标题归一化");
check("去括号内容", normalizeTitle("晴天 (Live)"), "晴天");
check("去标点空白", normalizeTitle("七里-香"), "七里香");
check("英文小写", normalizeTitle("Hello"), "hello");
check("空值", normalizeTitle(""), "");

console.log("匹配打分 · 版本标签");
ok("识别 Live", versionTags("晴天 (Live)").has("live"));
ok("识别伴奏", versionTags("晴天（伴奏）").has("伴奏"));
ok("识别女声版", versionTags("晴天 (女声版)").has("女声"));
ok("无标签为空", versionTags("晴天").size === 0);

console.log("匹配打分 · 歌手拆分");
check("多歌手", artistSet("周杰伦/温岚").size, 2);
check("中文逗号", artistSet("周杰伦，温岚").size, 2);

console.log("匹配打分 · 正向匹配");
const exact = scoreCandidate(src, track("晴天", ["周杰伦"]));
ok("原唱一致达到阈值", exact.score >= MATCH_THRESHOLD, `score=${exact.score}`);
ok("理由包含标题一致", exact.reason.includes("标题一致"));
ok("理由包含歌手一致", exact.reason.includes("歌手一致"));
ok("理由包含时长吻合", exact.reason.includes("时长吻合"));

const versioned = scoreCandidate({ ...src, name: "晴天 (Live)" }, track("晴天 (Live)", ["周杰伦"]));
ok("同版本 Live 可匹配", versioned.score >= MATCH_THRESHOLD, `score=${versioned.score}`);
ok("同版本加分", versioned.reason.includes("版本标签一致"));

console.log("匹配打分 · 反向拦截");
const cover = scoreCandidate(src, track("晴天", ["Lucky小爱"]));
ok("翻唱低于阈值", cover.score < MATCH_THRESHOLD, `score=${cover.score}`);
ok("翻唱理由说明一票否决", cover.reason.includes("一票否决"));

const liveVsStudio = scoreCandidate(src, track("晴天 (Live)", ["周杰伦"]));
ok("录音室版不匹配 Live 版", liveVsStudio.score < MATCH_THRESHOLD, `score=${liveVsStudio.score}`);
ok("版本不一致一票否决", liveVsStudio.reason.includes("一票否决"));

const otherSong = scoreCandidate(src, track("七里香", ["周杰伦"]));
check("不同歌标题不匹配", otherSong.score, 0);
check("不同歌原因", otherSong.reason, "标题不匹配");

console.log("匹配打分 · 边界");
const partialArtist = scoreCandidate({ ...src, artist: "周杰伦/温岚" }, track("屋顶", ["温岚"]));
check("标题不一致直接判 0（不看歌手）", partialArtist.score, 0);
const durationOff = scoreCandidate(src, track("晴天", ["周杰伦"], 400));
ok("时长差距过大扣分", durationOff.score < exact.score);
ok("时长差距过大仍可匹配", durationOff.score >= MATCH_THRESHOLD);
const titleContains = scoreCandidate({ ...src, name: "晴天晴天" }, track("晴天", ["周杰伦"]));
ok("标题包含给较低分", titleContains.score < exact.score);

console.log("匹配打分 · 阈值");
check("阈值常量", MATCH_THRESHOLD, 60);

console.log(`\n匹配打分: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
