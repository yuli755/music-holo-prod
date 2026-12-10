/**
 * 播放失败分级 —— 规则测试
 *
 * 核心断言：网络/通道整体故障绝不能被当成「单曲不可用」而触发自动连跳。
 */

import {
  classifyFailure,
  shouldAutoSkip,
  globalFailureMessage,
} from "../../../src/lib/failureClass.ts";
import { ERROR_CODE } from "../../../src/lib/errors.ts";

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

const make = (code) => ({ code, detail: "", title: "", tone: "warning", suggestions: [] });

console.log("失败分级 · 全局故障");
check("离线即全局", classifyFailure(make(ERROR_CODE.UNKNOWN), { offline: true }), "global");
check("上游不可达", classifyFailure(make(ERROR_CODE.UPSTREAM_UNAVAILABLE)), "global");
check("网络错误", classifyFailure(make(ERROR_CODE.NETWORK_ERROR)), "global");
check("目录不可用", classifyFailure(make(ERROR_CODE.CATALOG_UNAVAILABLE)), "global");

console.log("失败分级 · 单曲故障");
check("音源未返回地址", classifyFailure(make(ERROR_CODE.NO_AUDIO_URL)), "track");
check("无授权音源", classifyFailure(make(ERROR_CODE.NO_AUTHORIZED_SOURCE)), "track");
check("身份不符", classifyFailure(make(ERROR_CODE.ID_MISMATCH)), "track");
check("缺少原生 ID", classifyFailure(make(ERROR_CODE.MISSING_NATIVE_ID)), "track");
check("脚本异常", classifyFailure(make(ERROR_CODE.SOURCE_ERROR)), "track");
check("未知错误按单曲处理", classifyFailure(make(ERROR_CODE.UNKNOWN)), "track");
check("无错误对象按单曲处理", classifyFailure(null), "track");

console.log("失败分级 · 自动跳过");
ok("单曲失败允许连跳", shouldAutoSkip("track"));
ok("全局故障禁止连跳", !shouldAutoSkip("global"));

console.log("失败分级 · 提示文案");
ok("全局故障有提示", globalFailureMessage("global").includes("暂停自动切换"));
check("单曲失败无全局提示", globalFailureMessage("track"), "");

console.log(`\n失败分级: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
