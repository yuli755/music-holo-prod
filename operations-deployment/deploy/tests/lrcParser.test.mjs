/**
 * LRC 解析 —— 回归测试
 *
 * 钉死一个真机发现的缺陷：大量 LRC 在开头带一段「制作信息块」
 * （作词 / 作曲 / 编曲 / 制作人 / 吉他 / 录音 …），
 * 旧实现把它们当歌词逐行显示 —— 真机上播放前 ~30 秒，
 * 锁屏副标题显示的是「曲：周杰伦」而不是歌词。
 *
 * 修复口径（保守）：
 *   · 只过滤**开头连续**的制作信息块，不全文乱杀，避免误伤正文里的巧合文本；
 *   · 制作信息行必须命中明确的「角色词 + 冒号」格式；
 *   · 若整首歌只剩制作信息（纯音乐场景），过滤后为空是正确结果。
 */

import { register } from "node:module";
register(new URL("./aliasHooks.mjs", import.meta.url));

const { parseLrc, mergeLyrics, attachCharTimings } = await import("../../../src/lib/lrcParser.ts");

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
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

console.log("① 开头制作信息块必须被过滤");

// 真机样本（ID 2668397359，歌名《晴天 (原唱 周杰伦)》）：前 14 行全是制作信息
const REAL_SAMPLE = [
  "[00:00.000] 作词 : Chieh-lun Chou",
  "[00:00.000] 作曲 : Chieh-lun Chou",
  "[00:00.000]晴天 - 周杰伦 (Jay Chou)",
  "[00:02.250] 词：周杰伦",
  "[00:04.500] 曲：周杰伦",
  "[00:06.750] 编曲：周杰伦",
  "[00:09.000] 制作人：周杰伦",
  "[00:11.250] 吉他：周杰伦",
  "[00:13.500] 和声编导：周杰伦",
  "[00:15.750] 吉他：杰斐 Again",
  "[00:18.000] 录音：薛任侠",
  "[00:20.250] 鼓：薛迈可",
  "[00:22.510] 录音助理：蔡孟译",
  "[00:24.760] 录音工程：林迈庆（Alfa Studio）",
  "[00:30.000]故事的小黄花",
  "[00:34.000] 从出生那年就飘着",
].join("\n");

const parsed = parseLrc(REAL_SAMPLE);
check("真机样本：过滤后只剩 2 行真实歌词", parsed.length, 2);
check("第一行是真实歌词", parsed[0]?.text, "故事的小黄花");
check("第二行是真实歌词", parsed[1]?.text, "从出生那年就飘着");
check(
  "过滤后不再出现任何制作信息行",
  parsed.some((l) => /作词|作曲|编曲|制作人|录音工程/.test(l.text)),
  false
);
check(
  "真实歌词的时间戳保持不变",
  parsed[0]?.time,
  30
);

console.log("② 英文制作信息同样被过滤");

const EN_SAMPLE = [
  "[00:00.00] Lyricist: Jay Chou",
  "[00:00.00] Composer: Jay Chou",
  "[00:00.00] Arranger: Jay Chou",
  "[00:01.00] Producer: Jay Chou",
  "[00:05.00]Recording Studio: Alfa",
  "[00:06.00]Mastering: Someone",
  "[00:30.00] Hello world",
].join("\n");
const enParsed = parseLrc(EN_SAMPLE);
check("英文制作信息块被过滤", enParsed.length, 1);
check("保留真实歌词", enParsed[0]?.text, "Hello world");

console.log("③ 不得误伤真正的歌词");

const NORMAL = [
  "[00:00.00]囚鸟在正义的牢笼里哭泣",
  "[00:05.00]我想要怒放的生命",
  "[00:10.00]起飞的力量",
].join("\n");
const normalParsed = parseLrc(NORMAL);
check("普通歌词全部保留", normalParsed.length, 3);
check("首句不被误删", normalParsed[0]?.text, "囚鸟在正义的牢笼里哭泣");

// 正文中间出现的「唱：」类文本不属于开头连续块，应保留（保守策略）
const MIDDLE = [
  "[00:00.00]第一句歌词",
  "[00:05.00]编曲：某某",
  "[00:10.00]第二句歌词",
].join("\n");
const midParsed = parseLrc(MIDDLE);
check("非开头块内的疑似制作信息保留（保守，不全文乱杀）", midParsed.length, 3);

console.log("④ 整首都是制作信息时结果为空（纯音乐场景）");

const ALL_CREDITS = [
  "[00:00.00] 作词 : A",
  "[00:01.00] 曲 : B",
].join("\n");
check("全是制作信息 → 解析为空", parseLrc(ALL_CREDITS).length, 0);

console.log("⑤ 过滤不影响译文对齐与逐字时间轴");

const MAIN = [
  "[00:00.00] 作词 : A",
  "[00:10.00] 第一句",
  "[00:20.00] 第二句",
].join("\n");
const TRANS = [
  "[00:10.00] first line",
  "[00:20.00] second line",
].join("\n");
const merged = mergeLyrics(MAIN, TRANS);
check("过滤后译文仍按时间对齐", merged.length, 2);
check("第一句拿到译文", merged[0]?.translation, "first line");
check("第二句拿到译文", merged[1]?.translation, "second line");

const withChars = attachCharTimings(merged, "");
check("逐字时间轴仍为每行生成", withChars.every((l) => Array.isArray(l.chars) && l.chars.length > 0), true);
check("逐字切片数与字符数一致", withChars[0]?.chars.length, "第一句".length);

console.log(`\nLRC 解析：${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exitCode = 1;
