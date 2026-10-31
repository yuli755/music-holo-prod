/**
 * 进度条拖拽定位 —— 位置换算与节流判定测试
 *
 * useDragSeek 依赖 React，无法在零依赖 Node 环境里直接跑。
 * 这里测的是两段真机出过问题的纯逻辑：
 *   1. 指针坐标 → 播放位置的换算（含边界夹取、零宽容错）；
 *   2. 跨秒才更新的重渲染节流判定（卡顿修复的核心规则）。
 * 两者都从实现中按同样规则复刻，保证规则本身被钉死。
 */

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

/** 与 src/hooks/useDragSeek.ts 的 positionFromPointer 保持一致 */
function positionFromPointer(rect, clientX, duration) {
  if (rect.width <= 0) return 0;
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  return ratio * duration;
}

/** 与 usePlayer 的进度节流规则保持一致：跨整秒才更新 */
function shouldUpdatePosition(prev, next) {
  return Math.floor(prev) !== Math.floor(next);
}

console.log("进度条拖拽定位");

const bar = { left: 100, width: 200 };
const DUR = 180;

check("左端对应 0 秒", positionFromPointer(bar, 100, DUR), 0);
check("右端对应总时长", positionFromPointer(bar, 300, DUR), 180);
check("中点对应一半", positionFromPointer(bar, 200, DUR), 90);
check("60% 位置", positionFromPointer(bar, 220, DUR), 108);
check("左侧越界夹到 0", positionFromPointer(bar, 20, DUR), 0);
check("右侧越界夹到总时长", positionFromPointer(bar, 999, DUR), 180);
check("零宽元素返回 0，不产生 NaN", positionFromPointer({ left: 0, width: 0 }, 50, DUR), 0);
check("时长为 0 时返回 0", positionFromPointer(bar, 200, 0), 0);

// 真机复现过的具体数值：179 秒曲目，按下 15% 显示 26 秒，拖到 60% 显示 107 秒
check("真机用例 15% → 26 秒", Math.floor(positionFromPointer(bar, 130, 179)), 26);
check("真机用例 60% → 107 秒", Math.floor(positionFromPointer(bar, 220, 179)), 107);

console.log("播放进度重渲染节流");

check("同一秒内不更新", shouldUpdatePosition(12.1, 12.9), false);
check("跨秒才更新", shouldUpdatePosition(12.9, 13.0), true);
check("整秒原地不更新", shouldUpdatePosition(5, 5), false);
check("定位造成的大跳跃一定更新", shouldUpdatePosition(4, 107), true);
check("回退也更新", shouldUpdatePosition(107, 4), true);

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
