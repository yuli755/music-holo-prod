/**
 * 后台播放进度外推 —— 回归测试
 * ------------------------------------------------------------------
 * 真机故障（2026-11-04）：切到后台后 ExoPlayer 仍在解码（progress 事件
 * 每 500ms 一次），但通知栏 / 锁屏进度条冻结在同一个数值不动。
 *
 * 根因：页面被冻结 → 网页不再同步 position → 原生 MediaSession 的
 * lastPositionUpdateTime 停在旧值 → 系统外推的起点也是旧值。
 *
 * 解法：原生自己按 elapsedRealtime 外推位置并刷新 MediaSession，
 * 不依赖网页推送。纯逻辑放在这里，用单测钉死语义，原生侧实现等价版本。
 */

import { projectPosition } from "../../../src/lib/mediaProgress.ts";

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  if (Object.is(actual, expected)) {
    pass += 1;
  } else {
    fail += 1;
    console.log(`  失败: ${name}\n    期望 ${expected}，实际 ${actual}`);
  }
}

console.log("播放中：位置随时间前进");

check("不经过时间则位置不变", projectPosition(1000, 0, true), 1000);
check("经过 1 秒前进 1000ms", projectPosition(1000, 1000, true), 2000);
check("经过 250ms 前进 250ms", projectPosition(1000, 250, true), 1250);

console.log("暂停时：位置不前进（否则暂停后进度条还在走）");

check("暂停且经过 1 秒位置不变", projectPosition(1000, 1000, false), 1000);
check("暂停且经过 60 秒位置不变", projectPosition(1000, 60000, false), 1000);

console.log("边界：不能倒退、不能越过总时长");

check("负基准位置夹到 0", projectPosition(-500, 0, true), 0);
check("负经过时间按 0 处理", projectPosition(1000, -100, true), 1000);
check("超出总时长时夹到总时长", projectPosition(9000, 2000, true, 10000), 10000);
check("总时长未知时不做上限截断", projectPosition(9000, 2000, true, 0), 11000);
check("总时长未知且位置为 0", projectPosition(0, 5000, true, 0), 5000);

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
