/**
 * 歌词设置连线与歌词状态机 —— 回归测试
 *
 * 钉死三个真实出现过的缺陷：
 *   1. 设置页的「逐字流转」写进了 stageLyricWave（频谱波动字段），
 *      而舞台渲染读的是 stageWordFlow —— 用户拨动逐字开关没有任何效果；
 *   2. 「随歌曲波动」与「逐字流转」共用同一个字段，开一个关掉另一个；
 *   3. 歌词请求失败 / 无词被显示成「这首是纯音乐」，
 *      且歌词失败会连带影响音频错误提示（isResolving 被复用）。
 *
 * 本文件用源码静态断言代替运行时渲染：这些连线都是「哪个字段写给谁」
 * 的映射问题，静态断言既精确又能防止后续重构时悄悄改错。
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");

const read = (rel) => readFileSync(resolve(repo, rel), "utf8");

const viewPages = read("src/components/features/ViewPages.tsx");
const lyricStage = read("src/components/netease/LyricStage.tsx");
const usePlayer = read("src/hooks/usePlayer.ts");
const page = read("src/app/page.tsx");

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

console.log("① 逐字流转必须写进 stageWordFlow（不是 stageLyricWave）");

// 取 LyricStageConfig 的调用块，避免匹配到 props 类型声明里的同名标识符
const stageConfigCall = (() => {
  const start = viewPages.indexOf("<LyricStageConfig");
  const end = viewPages.indexOf("/>", start);
  return start >= 0 && end > start ? viewPages.slice(start, end) : "";
})();

check("设置面板存在 LyricStageConfig 调用", stageConfigCall.length > 0, true);
check(
  "逐字流转读取 stageWordFlow",
  /wordFlow=\{appSettings\.stageWordFlow\}/.test(stageConfigCall),
  true
);
check(
  "逐字流转回调写回 stageWordFlow",
  /onWordFlow=\{\(v\) => patchSettings\(\{ stageWordFlow: v \}\)\}/.test(stageConfigCall),
  true
);
check(
  "频谱波动回调写回 stageLyricWave",
  /onLyricWave=\{\(v\) => patchSettings\(\{ stageLyricWave: v \}\)\}/.test(stageConfigCall),
  true
);
check(
  "逐字流转不再误写 stageLyricWave",
  /onWordFlow=\{\(v\) => patchSettings\(\{ stageLyricWave: v \}\)\}/.test(stageConfigCall),
  false
);
check(
  "频谱波动不再误写 stageWordFlow",
  /onLyricWave=\{\(v\) => patchSettings\(\{ stageWordFlow: v \}\)\}/.test(stageConfigCall),
  false
);

console.log("② 舞台渲染逐字染色读同一个字段");

check(
  "LyricFlowText.enabled 读 stageWordFlow",
  /enabled=\{appSettings\.stageWordFlow\}/.test(lyricStage),
  true
);
check(
  "LyricFlowText.enabled 不读 stageLyricWave",
  /enabled=\{appSettings\.stageLyricWave\}/.test(lyricStage),
  false
);

console.log("③ 歌词请求状态独立于音频解析状态");

check(
  "usePlayer 导出 lyricLoadState",
  /lyricLoadState,\s*\n\s*retryLyrics,/.test(usePlayer),
  true
);
check(
  "usePlayer 导出 retryLyrics",
  /const retryLyrics = useCallback\(\(\) => \{/.test(usePlayer),
  true
);
check(
  "歌词失败进入 error 态",
  /setLyricLoadState\(!res\.ok \? "error" : nextLyrics\.length \? "ready" : "empty"\)/.test(usePlayer),
  true
);
check(
  "歌词空结果进入 empty 态而非 error",
  /setLyricLoadState\(!res\.ok \? "error" : nextLyrics\.length \? "ready" : "empty"\)/.test(usePlayer),
  true
);
check(
  "歌词请求有独立的请求序号（丢弃切歌后的过期响应）",
  /const requestId = \+\+lyricRequestRef\.current;/.test(usePlayer),
  true
);
check(
  "过期歌词响应被丢弃",
  /requestId !== lyricRequestRef\.current/.test(usePlayer),
  true
);

console.log("④ 空态文案不得断言为纯音乐");

check(
  "舞台不再出现「这首是纯音乐」",
  lyricStage.includes("这首是纯音乐"),
  false
);
check(
  "空态文案为「暂时没有可用歌词」",
  lyricStage.includes("暂时没有可用歌词"),
  true
);
check(
  "失败态提供「重试获取歌词」按钮",
  lyricStage.includes("重试获取歌词"),
  true
);
check(
  "失败态调用 onRetryLyrics",
  /onClick=\{onRetryLyrics\}/.test(lyricStage),
  true
);
check(
  "空态容器带 aria-live 播报",
  /aria-live="polite"/.test(lyricStage),
  true
);

console.log("⑤ 设置入口必须直达真正包含对应选项的分区");

check(
  "歌词舞台设置入口直达 appearance",
  /onOpenSettings=\{\(\) => openSettingsSection\("appearance"\)\}/.test(page),
  true
);
check(
  "悬浮歌词设置入口直达 lyrics",
  /onOpenSettings=\{\(\) => openSettingsSection\("lyrics"\)\}/.test(page),
  true
);
check(
  "设置分区 id 含 lyrics",
  /"appearance" \| "playback" \| "lyrics" \| "source" \| "account" \| "about"/.test(page),
  true
);

console.log(`\n歌词设置连线：${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exitCode = 1;
