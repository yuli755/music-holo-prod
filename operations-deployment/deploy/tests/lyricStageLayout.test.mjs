/**
 * 歌词舞台布局与状态 —— 回归测试
 *
 * 钉死三件容易在重构中悄悄退化的事：
 *   1. 三套布局必须同时存在且互斥：
 *      桌面 Web = 播放器视觉 + 歌词同屏（lg 双栏）；
 *      窄屏 Web = 上下分区（视觉在上、歌词在下）；
 *      Android  = 层级递进（播放器层 → 歌词详情层），歌词详情层隐藏左视觉。
 *      这三者曾经被混成「一张手机稿放大就是桌面版」。
 *   2. 歌词四态必须与音频解析状态解耦：
 *      loading / ready / empty / error，且 error 不得复用 isResolving。
 *   3. 歌词区无障碍语义：region + 可聚焦行 + 键盘激活 seek。
 *
 * 采用源码静态断言：这些都是「结构与分支的映射」问题，
 * 静态断言精确且不依赖渲染环境。
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const read = (rel) => readFileSync(resolve(repo, rel), "utf8");

const lyricStage = read("src/components/netease/LyricStage.tsx");
const usePlayer = read("src/hooks/usePlayer.ts");
const page = read("src/app/page.tsx");
const stageLayers = read("src/lib/stageLayers.ts");

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = Object.is(actual, expected);
  if (ok) {
    pass += 1;
    console.log(`  PASS  ${name}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${name}`);
    console.log(`        期望 ${JSON.stringify(expected)}`);
    console.log(`        实际 ${JSON.stringify(actual)}`);
  }
}

console.log("① 三套布局：Web 同屏 / 窄屏上下 / Android 层级");

check(
  "按运行环境决定是否分层（Android 用层级，Web 不用）",
  /const layeredNav = isAppRuntime;/.test(lyricStage),
  true
);
check(
  "歌词详情层与层级状态挂钩",
  /const lyricDetailOpen = !layeredNav \|\| stageLevel === "lyrics";/.test(lyricStage),
  true
);
check(
  "桌面 Web 为双栏（lg grid-cols）",
  /lg:grid-cols-\[minmax\(0,1fr\)_minmax\(0,1\.1fr\)\]/.test(lyricStage),
  true
);
check(
  "窄屏为上下分区（flex-col）",
  /"flex flex-col gap-4 lg:grid lg:grid-cols/.test(lyricStage),
  true
);
check(
  "窄屏歌词区与视觉区有明确的高度衔接（top-[38vh]）",
  /top-\[38vh\]/.test(lyricStage),
  true
);
check(
  "Android 歌词详情层隐藏左视觉",
  /const leftPhase = layeredNav \? !lyricDetailOpen : true;/.test(lyricStage),
  true
);
check(
  "层级导航有独立的状态机（player / lyrics 两层）",
  /export type StageLevel/.test(stageLayers) && /nextStageLevel/.test(stageLayers) && /previousStageLevel/.test(stageLayers),
  true
);

console.log("② 歌词四态与音频解析状态解耦");

check(
  "舞台接收独立的 lyricLoadState",
  /lyricLoadState: LyricLoadState;/.test(lyricStage),
  true
);
check(
  "舞台不再用 isResolving 判断歌词加载中",
  /lyricLoadState === "loading"/.test(lyricStage) && !/isResolving \? <Loader2/.test(lyricStage),
  true
);
check(
  "empty 态文案不断言为纯音乐",
  /暂时没有可用歌词/.test(lyricStage) && !/这首是纯音乐/.test(lyricStage),
  true
);
check(
  "error 态提供歌词重试入口",
  /onRetryLyrics/.test(lyricStage) && /重试获取歌词/.test(lyricStage),
  true
);
check(
  "播放器导出四态",
  /lyricLoadState,/.test(usePlayer),
  true
);

console.log("③ 歌词区无障碍语义");

check(
  "歌词容器是 region 且有可读名称",
  /role="region"/.test(lyricStage) && /aria-label=\{`歌词/.test(lyricStage),
  true
);
check(
  "歌词行可聚焦",
  /tabIndex=\{0\}/.test(lyricStage),
  true
);
check(
  "歌词行语义为 button 并标记当前句",
  /role="button"/.test(lyricStage) && /aria-current=\{active \? "true" : undefined\}/.test(lyricStage),
  true
);
check(
  "歌词行支持 Enter / Space 激活 seek",
  /e\.key === "Enter" \|\| e\.key === " "/.test(lyricStage) && /onSeek\(line\.time\)/.test(lyricStage),
  true
);
check(
  "歌词行有焦点可见样式",
  /focus-visible:ring-2/.test(lyricStage),
  true
);
check(
  "空态容器带 aria-live 播报",
  /aria-live="polite"/.test(lyricStage),
  true
);

console.log("④ 海报规格文案不得承诺原型内分享");

const poster = read("src/components/netease/LyricPosterModal.tsx");
check(
  "海报不再写「可直接分享到社交平台」",
  poster.includes("可直接分享到社交平台"),
  false
);
check(
  "海报写明 1080 × 1440 与本地生成",
  /1080 × 1440 PNG/.test(poster),
  true
);

console.log("④ 点歌词 → seek 链路（端到端接线）");

check(
  "歌词行点击调用 onSeek(line.time)",
  /onClick=\{\(\) => onSeek\(line\.time\)\}/.test(lyricStage),
  true
);
check(
  "歌词行键盘激活同样调用 onSeek(line.time)",
  /onSeek\(line\.time\)/.test(lyricStage) && /e\.key === "Enter" \|\| e\.key === " "/.test(lyricStage),
  true
);
check(
  "舞台对外暴露 onSeek 回调",
  /onSeek: \(t: number\) => void;/.test(lyricStage),
  true
);
check(
  "页面把 player.seek 接到舞台的 onSeek",
  /onSeek=\{player\.seek\}/.test(page),
  true
);

console.log("⑤ seek 失败必须可见且可回滚（不让高亮与声音脱节）");

check(
  "原生 seek 失败时回滚到真实位置",
  /const previous = currentTimeRef\.current;[\s\S]{0,400}?setCurrentTime\(previous\)/.test(usePlayer),
  true
);
check(
  "原生 seek 失败不再静默吞掉",
  /NativeAudio\.seek\([\s\S]{0,200}?\.catch\(\(\) => \{[\s\S]{0,300}?notify\("err"/.test(usePlayer),
  true
);
check(
  "Web 无可定位音源时给出提示",
  /if \(!a \|\| !a\.src\) \{[\s\S]{0,300}?notify\("err"/.test(usePlayer),
  true
);
check(
  "seek 目标做非负钳制",
  /const target = Math\.max\(0, t\);/.test(usePlayer),
  true
);

console.log(`\n歌词舞台布局与状态：${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exitCode = 1;
