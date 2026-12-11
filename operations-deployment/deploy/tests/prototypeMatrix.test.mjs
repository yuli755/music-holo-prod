/**
 * 原型 ↔ 实现一致性 —— 防腐化回归测试
 *
 * 背景：这套原型已经被用作「后续逐项实现的契约」，但前几轮出现过两类脱节：
 *   1. 原型声称已实现，代码里根本没有（多选编辑 / 首次引导 / 歌曲百科 / 本地音乐无入口）；
 *   2. 原型引用了不存在的文件（stage-netease-1to1.html）。
 * 这类问题靠人肉维护覆盖矩阵必然复发，因此把「结构性事实」固化成断言。
 *
 * 本测试锁住的是**不会随日常开发改变的事实**：
 *   - 原型目录的文件清单与屏数（与索引声明一致）
 *   - 原型之间不存在断链、不存在指向已删稿的引用
 *   - 已被判定为「本期不做 / 待实现」的能力，在代码里确实仍然没有（防止被悄悄实现却没同步文档）
 *   - 已被判定为「已接入」的能力，在代码里确实存在入口
 *   - 原型中出现的关键交互，在代码里有对应的实现锚点
 *
 * 若某次实现真的完成了某项（例如多选编辑落地了），请同步更新覆盖矩阵，
 * 并把本文件对应的断言从「未实现」翻转为「已实现」——这正是想要的显式确认动作。
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const protoDir = resolve(repo, "design-reference/design/prototype");

const read = (rel) => readFileSync(resolve(repo, rel), "utf8");
const readProto = (name) => readFileSync(resolve(protoDir, name), "utf8");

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

const protoFiles = readdirSync(protoDir).filter((f) => f.endsWith(".html")).sort();
const indexHtml = readProto("index.html");
const matrix = read("project-documentation/docs/plans/2026-12-06-prototype-coverage-matrix.md");

console.log("① 原型集结构：索引声明与实际文件一致");

const contentFiles = protoFiles.filter((f) => f !== "index.html");
check("原型文件数（不含索引）为 20", contentFiles.length, 20);
check(
  "索引声明的文件数与实际一致",
  /(\d+)\s*个文件/.exec(indexHtml)?.[1],
  "20"
);

let totalScreens = 0;
for (const f of protoFiles) {
  const t = readProto(f);
  totalScreens += (t.match(/<div class="phone/g) ?? []).length;
}
check("全目录屏数为 103", totalScreens, 103);
check(
  "索引声明的屏数与实际一致",
  /(\d+)\s*屏/.exec(indexHtml)?.[1],
  "103"
);
check(
  "覆盖矩阵声明的屏数与实际一致",
  /(\d+)\s*份文件 · (\d+)\s*屏/.exec(matrix)?.[2],
  "103"
);

console.log("② 不存在断链，也不引用已删除的稿");

const deleted = ["12-stage-v2.html", "13-netease-faithful.html", "14-product-vs-netease.html", "19-ui-optimization.html"];
let brokenLinks = 0;
let staleRefs = 0;
for (const f of protoFiles) {
  const t = readProto(f);
  for (const m of t.matchAll(/href="([0-9][^"]*\.html)"/g)) {
    if (!protoFiles.includes(m[1])) brokenLinks += 1;
  }
  for (const d of deleted) {
    if (t.includes(d)) staleRefs += 1;
  }
}
check("内部链接无断链", brokenLinks, 0);
check("不引用已删除的原型稿", staleRefs, 0);

console.log("③ 「本期不做 / 待实现」的判定与代码现状一致");

const usePlayer = read("src/hooks/usePlayer.ts");
const pageSrc = read("src/app/page.tsx");
const viewPages = read("src/components/features/ViewPages.tsx");

// G8 多选编辑：原型已标「待实现规格」，代码里不应出现批量选择状态
check(
  "多选编辑仍未实现（无批量选择状态）",
  /selectedTracks|batchSelect|multiSelectMode/.test(pageSrc + viewPages + usePlayer),
  false
);
check(
  "多选编辑在原型中已标注为待实现规格",
  readProto("10-finals-all.html").includes("待实现规格"),
  true
);

// G9 首次引导：本轮已实现，代码与原型都必须存在
const guide = read("src/components/FirstRunGuide.tsx");
check(
  "首次引导组件存在",
  guide.includes("GUIDE_DONE_KEY") && guide.includes("first-run-guide"),
  true
);
check(
  "首次引导挂载在根 layout",
  read("src/app/layout.tsx").includes("<FirstRunGuide />"),
  true
);
check(
  "首次引导与 PWA 安装提示通过事件互斥",
  guide.includes("holo-guide-open") && read("src/components/PwaPrompts.tsx").includes("guideOpen"),
  true
);
check(
  "首次引导原型标为已实现",
  readProto("8-misc-all.html").includes("首次启动引导（已实现）"),
  true
);

// G10 歌曲百科：本期不做，代码不应有该入口
check(
  "歌曲百科入口不存在（本期不做）",
  /歌曲百科|trackEncyclopedia|songWiki/.test(pageSrc + viewPages),
  false
);

// A3 本地音乐：已接入，代码必须有独立路由 + 页面入口
check(
  "本地音乐独立路由存在",
  existsSync(resolve(repo, "src/app/local-music/page.tsx")),
  true
);
check(
  "「我的」页提供本地音乐入口",
  pageSrc.includes('href="/local-music"'),
  true
);
check(
  "原型标注本地音乐已接入",
  readProto("10-finals-all.html").includes("已接入独立路由"),
  true
);

console.log("④ 关键交互在代码里有实现锚点");

// 歌词：四态 + seek + 来源标注
check(
  "歌词四态在代码中存在",
  ["loading", "ready", "empty", "error"].every((s) => read("src/types/music.ts").includes(`"${s}"`)),
  true
);
check(
  "歌词来源标注在舞台中存在",
  read("src/components/netease/LyricStage.tsx").includes("歌词来自"),
  true
);
check(
  "海报三模板在实现中存在",
  ["holo", "minimal", "retro"].every((s) => read("src/components/netease/LyricPosterModal.tsx").includes(`"${s}"`)),
  true
);
check(
  "系统歌词四条路径在设置中存在",
  ["overlayLyric", "docPip", "mediaLyric", "mobileKeepAlive"].every((s) => read("src/lib/floatingLyric.ts").includes(s)),
  true
);

// 账号恢复：三种方式 + 一次性恢复码
const authModal = read("src/components/netease/AuthModal.tsx");
check(
  "账号找回三方式在实现中存在",
  ["recoveryCode", "securityAnswer", "token"].every((s) => authModal.includes(s)),
  true
);
check(
  "注册成功展示一次性恢复码",
  authModal.includes("registeredCodes") && authModal.includes("auth-recovery-codes"),
  true
);
check(
  "原型已画出找回三方式",
  readProto("3-overlays.html").includes("密保答案") && readProto("3-overlays.html").includes("恢复码"),
  true
);

// 失败态：必须有恢复动作，不能只有文案
const comments = read("src/components/netease/CommentsPanel.tsx");
check(
  "评论失败态有重试动作",
  comments.includes("重新加载") && comments.includes("onClick={retry}"),
  true
);
check(
  "专辑曲目失败有内联错误与重试",
  read("src/hooks/useCatalog.ts").includes("retryAlbum") && pageSrc.includes("catalog.retryAlbum()"),
  true
);
check(
  "列表页错误块具备 aria 语义",
  ["ArtistSquare.tsx", "StyleSquare.tsx", "PlaylistSquare.tsx"].every((f) =>
    read(`src/components/netease/${f}`).includes('role="alert"')
  ),
  true
);

console.log("⑤ 矩阵与索引保持同步（防止文档漂移）");

check(
  "矩阵含去重后的文件清单节",
  matrix.includes("文件清单（2026-12-09 去重后）"),
  true
);
check(
  "矩阵含缺口清单节",
  matrix.includes("剩余缺口清单与排期"),
  true
);
check(
  "矩阵章节编号无重复",
  (() => {
    const heads = [...matrix.matchAll(/^## ([一二三四五六七八九十]+)、/gm)].map((m) => m[1]);
    return new Set(heads).size === heads.length;
  })(),
  true
);
check(
  "索引把 22 号稿标为实现基准",
  indexHtml.includes("实现基准"),
  true
);

console.log(`\n原型 ↔ 实现一致性：${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exitCode = 1;
