/**
 * 跨平台歌词来源 —— 解析逻辑测试
 *
 * 重点覆盖上游真实返回形态：
 *   - QQ 返回 base64，酷狗下载接口也返回 base64；
 *   - 但也可能直接给明文 LRC（不同环境实测都出现过）；
 *   - 脏数据（HTML 错误页、空字段、非法 base64）绝不能抛异常。
 */

import {
  decodeLyricPayload,
  cleanLrc,
  pickQqLyric,
  pickKugouCandidate,
} from "../../../src/lib/adapters/lyricProviders.ts";

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = Object.is(actual, expected);
  if (ok) pass += 1;
  else {
    fail += 1;
    console.log(`  失败: ${name}\n    期望 ${JSON.stringify(expected)}\n    实际 ${JSON.stringify(actual)}`);
  }
}

function ok(name, cond, detail = "") {
  if (cond) pass += 1;
  else {
    fail += 1;
    console.log(`  失败: ${name}${detail ? ` :: ${detail}` : ""}`);
  }
}

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");

console.log("歌词来源 · base64 解码");
const lrc = "[ti:恋人]\n[00:00.99]恋人 - 李荣浩\n[00:03.63]词：刘嘉星";
check("标准 base64 解码", decodeLyricPayload(b64(lrc)), lrc);
check("明文 LRC 原样返回", decodeLyricPayload(lrc), lrc);
check("空字符串", decodeLyricPayload(""), "");
check("null", decodeLyricPayload(null), "");
check("非字符串", decodeLyricPayload(123), "");
check("非法 base64 回退原文", decodeLyricPayload("!!!not-base64!!!"), "!!!not-base64!!!");
ok("HTML 错误页原样返回（由上层判空）", decodeLyricPayload("<html>404</html>").includes("html"));

console.log("歌词来源 · LRC 清洗");
const messy = [
  "[ti:恋人]",
  "[by:someone]",
  "[offset:0]",
  "",
  "[00:00.99]恋人 - 李荣浩",
  "[00:03.63]词：刘嘉星",
  "[al:黑马]",
].join("\r\n");
const cleaned = cleanLrc(messy);
ok("保留 ti 标签", cleaned.includes("[ti:恋人]"));
ok("保留 ar/al/length", cleanLrc("[ar:张三]\n[al:专辑]\n[length:03:00]").includes("[ar:张三]"));
ok("去掉 by", !cleaned.includes("[by:"));
ok("去掉 offset", !cleaned.includes("[offset:"));
ok("去掉空行", !cleaned.includes("\n\n"));
ok("保留时间行", cleaned.includes("[00:00.99]恋人 - 李荣浩"));
ok("统一换行为 \\n", !cleaned.includes("\r"));
check("空输入", cleanLrc(""), "");

console.log("歌词来源 · QQ 响应提取");
const qqBody = { req_1: { code: 0, data: { lyric: b64(lrc), trans: "" } } };
check("取 req_1.data.lyric", pickQqLyric(qqBody), b64(lrc));
check("缺少 req_1 时取 data", pickQqLyric({ data: { lyric: "x" } }), "x");
check("code 24001 空歌词返回空", pickQqLyric({ req_1: { code: 24001, data: { lyric: "" } } }), "");
check("非对象返回空", pickQqLyric(null), "");
check("lyric 非字符串返回空", pickQqLyric({ req_1: { data: { lyric: 123 } } }), "");

console.log("歌词来源 · 酷狗候选提取");
const kgBody = { candidates: [{ id: "109985381", accesskey: "A26FB81C" }] };
const cand = pickKugouCandidate(kgBody);
check("取 id", cand?.id, "109985381");
check("取 accesskey", cand?.accesskey, "A26FB81C");
check("跳过缺 accesskey 的候选", pickKugouCandidate({ candidates: [{ id: "1" }, { id: "2", accesskey: "k" }] })?.id, "2");
check("无候选返回 null", pickKugouCandidate({ candidates: [] }), null);
check("结构异常返回 null", pickKugouCandidate(null), null);

console.log("歌词来源 · 端到端形态");
const kgDownload = { content: b64(lrc) };
check("酷狗下载内容可解码", cleanLrc(decodeLyricPayload(kgDownload.content)), cleanLrc(lrc));

console.log(`\n歌词来源: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
