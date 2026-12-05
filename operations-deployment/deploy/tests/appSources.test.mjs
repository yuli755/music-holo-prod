/**
 * App 音源清单规范化 —— 升级兼容与默认启用测试
 *
 * 关键断言：旧版本存下来的「内置空占位源」在升级后必须自动换成
 * 真实内置脚本，否则用户升级了但行为没变（仍然没有可用音源）。
 */

import {
  builtinAppSource,
  normalizeAppSources,
  pickActiveSourceCode,
} from "../../../src/lib/appSources.ts";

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

console.log("音源清单 · 内置源");
const builtin = builtinAppSource();
check("内置源 ID", builtin.id, 0);
ok("内置源携带脚本", builtin.code.length > 100);
ok("内置源默认启用", builtin.enabled === true);
ok("内置源标记 isBuiltin", builtin.isBuiltin === true);
check("内置源平台", builtin.supportedPlatforms.join(","), "netease");

console.log("音源清单 · 空/坏数据");
check("null 返回内置源", normalizeAppSources(null).length, 1);
check("对象返回内置源", normalizeAppSources({ a: 1 }).length, 1);
ok("内置源始终在首位", normalizeAppSources(null)[0].isBuiltin === true);

console.log("音源清单 · 旧版空占位自动升级");
const legacy = normalizeAppSources([
  { id: 0, name: "旧内置", code: "", isBuiltin: true, enabled: true, supportedPlatforms: ["netease"] },
]);
check("只有一个内置源", legacy.length, 1);
ok("旧空 code 被刷新成新脚本", legacy[0].code.length > 100);
check("名称使用当前版本", legacy[0].name, builtin.name);

console.log("音源清单 · 用户音源保留");
const withUser = normalizeAppSources([
  { id: 0, isBuiltin: true, code: "" },
  { id: 1750000000000, name: "我的音源", code: "console.log(1)", enabled: true },
]);
check("内置 + 用户", withUser.length, 2);
check("用户音源保留", withUser[1].name, "我的音源");
check("用户音源 code 保留", withUser[1].code, "console.log(1)");
ok("用户音源不被标记内置", withUser[1].isBuiltin === false);

console.log("音源清单 · 缺字段补齐");
const sparse = normalizeAppSources([{ id: 5, name: "裸脚本", code: "x" }]);
check("缺版本补默认", sparse[1].version, "1.0.0");
check("缺作者补默认", sparse[1].author, "本机用户");
ok("缺 enabled 视为启用", sparse[1].enabled);
check("缺平台补 netease", sparse[1].supportedPlatforms.join(","), "netease");

console.log("音源清单 · 删除内置后自动补回");
const deleted = normalizeAppSources([{ id: 9, name: "用户源", code: "x" }]);
check("内置源被补回", deleted.filter((s) => s.isBuiltin).length, 1);
ok("补回后在首位", deleted[0].isBuiltin === true);

console.log("音源选择 · 优先级");
const enabledNet = { ...builtinAppSource(), enabled: true };
const qqOther = { id: 2, name: "网易源", code: "z", enabled: true, supportedPlatforms: ["netease"] };
check("优先已启用且支持的", pickActiveSourceCode([{ ...enabledNet, enabled: false }], "netease").slice(0, 10), builtin.code.slice(0, 10));
check("未启用时仍回退声明支持者", pickActiveSourceCode([qqOther], "netease"), "z");
check("不支持该平台返回空", pickActiveSourceCode([{ ...qqOther, supportedPlatforms: ["qq"] }], "netease"), "");
check("空 code 不使用", pickActiveSourceCode([{ ...qqOther, code: "" }], "netease"), "");
check("空列表返回空", pickActiveSourceCode([], "netease"), "");

console.log(`\n音源清单: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
