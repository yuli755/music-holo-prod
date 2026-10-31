/**
 * 按网络类型自动选档 —— 决策规则测试
 *
 * 规则来自真机实测的码率差异：无损约 1660 kbps，高品质约 321 kbps，
 * 相差约 5 倍。移动数据下必须收敛，WiFi 下应放开。
 * 这里把每条决策分支和防抖规则都钉死。
 */

import {
  decideQuality,
  normalizeEffectiveType,
  shouldSwitchQuality,
  autoQualityApplies,
} from "../../../src/lib/networkQuality.ts";

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = Object.is(actual, expected);
  if (ok) {
    pass += 1;
  } else {
    fail += 1;
    console.log(`  失败: ${name}\n    期望 ${expected}，实际 ${actual}`);
  }
}

console.log("网络类型 → 音质档位");

check("WiFi 用无损", decideQuality({ kind: "wifi" }).quality, "flac");
check("以太网用无损", decideQuality({ kind: "ethernet" }).quality, "flac");
check("5G 用无损", decideQuality({ kind: "cellular", generation: "5g" }).quality, "flac");
check("4G 用高品质", decideQuality({ kind: "cellular", generation: "4g" }).quality, "320k");
check("3G 用标准", decideQuality({ kind: "cellular", generation: "3g" }).quality, "128k");
check("2G 用标准", decideQuality({ kind: "cellular", generation: "2g" }).quality, "128k");
check(
  "蜂窝世代未知时取高品质",
  decideQuality({ kind: "cellular", generation: "unknown" }).quality,
  "320k"
);
check("蜂窝未提供世代时取高品质", decideQuality({ kind: "cellular" }).quality, "320k");
check("网络类型未知取高品质", decideQuality({ kind: "unknown" }).quality, "320k");
check("无网络取标准", decideQuality({ kind: "none" }).quality, "128k");

console.log("省流量模式优先级最高");

check("省流量覆盖 WiFi", decideQuality({ kind: "wifi", saveData: true }).quality, "128k");
check(
  "省流量覆盖 5G",
  decideQuality({ kind: "cellular", generation: "5g", saveData: true }).quality,
  "128k"
);

console.log("决策都带中文理由");

check("WiFi 理由非空", decideQuality({ kind: "wifi" }).reason.length > 0, true);
check(
  "省流量理由提到省流量",
  decideQuality({ kind: "wifi", saveData: true }).reason.includes("省流量"),
  true
);
check("4G 理由提到高品质", decideQuality({ kind: "cellular", generation: "4g" }).reason.includes("高品质"), true);

console.log("effectiveType 归一");

check("slow-2g 归为 2g", normalizeEffectiveType("slow-2g"), "2g");
check("大写 4G 归为 4g", normalizeEffectiveType("4G"), "4g");
check("3g 原样", normalizeEffectiveType("3g"), "3g");
check("空值归为 unknown", normalizeEffectiveType(undefined), "unknown");
check("无法识别归为 unknown", normalizeEffectiveType("lte-a"), "unknown");

console.log("切换防抖");

check("档位相同不切换", shouldSwitchQuality("flac", "flac"), false);
check("档位不同才切换", shouldSwitchQuality("320k", "flac"), true);
check("从无损降到标准要切换", shouldSwitchQuality("flac", "128k"), true);

console.log("尊重用户显式选择");

check("自动开启且未锁定则生效", autoQualityApplies(true, false), true);
check("用户锁定后不生效", autoQualityApplies(true, true), false);
check("自动关闭则不生效", autoQualityApplies(false, false), false);
check("既关闭又锁定不生效", autoQualityApplies(false, true), false);

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
