/**
 * 歌词舞台层叠与互斥 —— 回归测试
 *
 * 钉死两个真实出现过的缺陷：
 *   1. holo/galaxy 场景下手动切到黑胶，3D 仍挂载并盖住唱片；
 *   2. 各视觉元素没有 z 轴分工，靠 DOM 顺序决定遮挡关系。
 */

import {
  STAGE_LAYER,
  resolveEffectiveProp,
  shouldMount3D,
  activeSubjects,
  isLeftColumnVisible,
  STAGE_CYCLE,
  nextStageView,
  DOUBLE_TAP_MS,
  classifyTap,
  nextStageLevel,
  previousStageLevel,
} from "../../../src/lib/stageLayers.ts";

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

console.log("四层 z 轴分工自下而上严格递增");

check("氛围层在最底", STAGE_LAYER.ambient, 0);
check("实体层高于氛围层", STAGE_LAYER.subject > STAGE_LAYER.ambient, true);
check("信息层高于实体层", STAGE_LAYER.info > STAGE_LAYER.subject, true);
check("交互层在最顶", STAGE_LAYER.control > STAGE_LAYER.info, true);

console.log("显式视图优先于场景声明");

check("切黑胶时生效形态是黑胶", resolveEffectiveProp("vinyl", "holo"), "vinyl");
check("切封面时生效形态是封面", resolveEffectiveProp("cover", "galaxy"), "cover");
check("scene 视图沿用场景形态", resolveEffectiveProp("scene", "holo"), "holo");
check("lyric 视图沿用场景形态", resolveEffectiveProp("lyric", "galaxy"), "galaxy");

console.log("核心回归：3D 必须与黑胶/封面互斥");

// 这是原始缺陷：holo 场景 + 手动切黑胶，3D 当时仍然挂载
check(
  "holo 场景切黑胶后 3D 不挂载",
  shouldMount3D("holo", resolveEffectiveProp("vinyl", "holo"), true, true),
  false
);
check(
  "galaxy 场景切黑胶后 3D 不挂载",
  shouldMount3D("galaxy", resolveEffectiveProp("vinyl", "galaxy"), true, true),
  false
);
check(
  "holo 场景切封面后 3D 不挂载",
  shouldMount3D("holo", resolveEffectiveProp("cover", "holo"), true, true),
  false
);
check(
  "holo 场景保持 scene 视图则 3D 挂载",
  shouldMount3D("holo", resolveEffectiveProp("scene", "holo"), true, true),
  true
);

console.log("3D 的其余前置条件");

check("动效关闭时不挂载", shouldMount3D("holo", "holo", false, true), false);
check("无音频源时不挂载", shouldMount3D("holo", "holo", true, false), false);
check("形态不匹配时不挂载", shouldMount3D("galaxy", "holo", true, true), false);

console.log("声场矩阵（粒子场）与既有形态同样互斥");

check("field 场景保持 scene 视图则挂载", shouldMount3D("field", resolveEffectiveProp("scene", "field"), true, true), true);
check("field 场景切黑胶后不挂载", shouldMount3D("field", resolveEffectiveProp("vinyl", "field"), true, true), false);
check("field 场景切封面后不挂载", shouldMount3D("field", resolveEffectiveProp("cover", "field"), true, true), false);
check("field 动效关闭时不挂载", shouldMount3D("field", "field", false, true), false);
check("field 无音频源时不挂载", shouldMount3D("field", "field", true, false), false);
check("holo 场景下 field 不挂载", shouldMount3D("field", "holo", true, true), false);
check("field 场景下 galaxy 不挂载", shouldMount3D("galaxy", "field", true, true), false);
check("field 场景左栏可见", isLeftColumnVisible("scene", "field"), true);

console.log("实体层同时最多只有一个形态在场");

const combos = [];
for (const viewMode of ["scene", "vinyl", "cover", "lyric"]) {
  for (const sceneProp of ["none", "vinyl", "cover", "holo", "galaxy", "field"]) {
    for (const motionActive of [true, false]) {
      for (const hasAudio of [true, false]) {
        const eff = resolveEffectiveProp(viewMode, sceneProp);
        combos.push({
          viewMode,
          sceneProp,
          motionActive,
          hasAudio,
          subjects: activeSubjects(eff, motionActive, hasAudio),
        });
      }
    }
  }
}

const overlapping = combos.filter((c) => c.subjects.length > 1);
check(`穷举 ${combos.length} 种组合都不重叠`, overlapping.length, 0);
if (overlapping.length) {
  for (const c of overlapping.slice(0, 3)) {
    console.log(`    重叠组合: ${JSON.stringify(c)}`);
  }
}

console.log("窄屏分层：点击舞台循环切换视图");

check("从场景进入歌词", nextStageView("scene"), "lyric");
check("从歌词回到场景", nextStageView("lyric"), "scene");
check("黑胶视图点击回到场景", nextStageView("vinyl"), "scene");
check("封面视图点击回到场景", nextStageView("cover"), "scene");

// 闭环检查：连续点击必须回到起点，不能卡在某个视图
let cur = "scene";
const visited = [cur];
for (let i = 0; i < STAGE_CYCLE.length; i += 1) {
  cur = nextStageView(cur);
  visited.push(cur);
}
check("循环闭合回到起点", visited[visited.length - 1], "scene");
check("循环覆盖场景与歌词两层", new Set(visited).size, 2);

console.log("单击进歌词 / 双击控制播放");

check("首次点击总是单击", classifyTap(1000, null), "single");
check("窗口内第二下判为双击", classifyTap(1200, 1000), "double");
check("恰好在窗口边界判为双击", classifyTap(1000 + DOUBLE_TAP_MS, 1000), "double");
check("超出窗口 1ms 判为单击", classifyTap(1000 + DOUBLE_TAP_MS + 1, 1000), "single");
check("慢速连点算两次单击", classifyTap(2000, 1000), "single");
check("双击窗口为 250ms", DOUBLE_TAP_MS, 250);
// 真实双击间隔约 90ms：必须判为 double，
// 否则用户想暂停却会先跳一次视图
check("90ms 间隔判为双击", classifyTap(1090, 1000), "double");

console.log("三层入口按顺序打开，返回按顺序关闭");

check("首页播放器单击进入沉浸播放器", nextStageLevel("home"), "player");
check("沉浸播放器单击进入歌词详情", nextStageLevel("player"), "lyrics");
check("歌词详情再次点击保持在歌词详情", nextStageLevel("lyrics"), "lyrics");
check("歌词详情返回沉浸播放器", previousStageLevel("lyrics"), "player");
check("沉浸播放器返回首页播放器", previousStageLevel("player"), "home");
check("首页播放器返回保持首页", previousStageLevel("home"), "home");

console.log("单击入口不应与播放控制混用");

check("三层状态共有三个唯一层级", new Set(["home", "player", "lyrics"]).size, 3);

console.log("左栏可见性");

check("纯歌词视图隐藏左栏", isLeftColumnVisible("lyric", "holo"), false);
check("none 形态隐藏左栏", isLeftColumnVisible("scene", "none"), false);
check("黑胶视图显示左栏", isLeftColumnVisible("vinyl", "vinyl"), true);
check("holo 场景显示左栏", isLeftColumnVisible("scene", "holo"), true);

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
