/**
 * 深色模式令牌层 —— 覆盖率与对比度测试
 *
 * 深色模式不能「打开开关就算完」：组件里还有上千处字面色值，
 * 提前开启会得到一半黑一半白的界面。所以这里守两条：
 *   1. 字面色值总数只能减少（棘轮），防止新代码把它加回去
 *   2. 深色令牌在深色底上的对比度达标
 * 转换进度见 project-documentation/docs/plans/2026-12-06-dark-mode-plan.md。
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

let pass = 0;
let fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) pass += 1;
  else {
    fail += 1;
    console.log(`  失败: ${name}${detail ? ` :: ${detail}` : ""}`);
  }
};

/* ---------- WCAG ---------- */
const channel = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

/* ---------- 遍历组件树，统计字面色值 ---------- */
const LITERAL = /(?:bg|text|border)-\[#[0-9a-fA-F]{3,6}\]/g;

function walk(dir, out = []) {
  const abs = new URL(dir, root);
  for (const name of readdirSync(abs)) {
    const rel = join(dir, name);
    const st = statSync(new URL(rel, root));
    if (st.isDirectory()) walk(rel, out);
    else if (name.endsWith(".tsx")) out.push(rel);
  }
  return out;
}

const files = [...walk("src/components"), ...walk("src/app")];
const perFile = files.map((f) => ({ f, n: (read(f).match(LITERAL) || []).length })).filter((x) => x.n > 0);
const total = perFile.reduce((s, x) => s + x.n, 0);

console.log("深色模式 · 字面色值棘轮");
{
  // 基线 = 2026-12-06 完成 TrackList 转换后的实际值。只允许往下走。
  const BASELINE = 1000;
  ok(`字面色值总数不超过基线 ${BASELINE}`, total <= BASELINE, `实际 ${total}`);
  ok("TrackList 已完全令牌化", !perFile.some((x) => x.f.endsWith("TrackList.tsx")));
  ok("已转换的文件数 ≥ 1", perFile.length < files.length, `${files.length - perFile.length}/${files.length} 个文件已无字面色值`);
}

console.log("深色模式 · 令牌对比度");
{
  const css = read("src/app/globals.css");
  const darkBlock = css.slice(css.indexOf('[data-holo-scheme="dark"] {'));
  const grab = (name) => {
    const m = darkBlock.match(new RegExp(`--${name}\\s*:\\s*(#[0-9a-fA-F]{6})`));
    return m ? m[1] : null;
  };

  const surface = grab("holo-surface");
  const textStrong = grab("holo-text-strong");
  const textMuted = grab("holo-text-muted");
  const textSubtle = grab("holo-text-subtle");
  const red = grab("holo-red");

  ok("深色块已定义 surface", !!surface, String(surface));
  ok("正文 ≥ 4.5:1", contrast(textStrong, surface) >= 4.5, `${contrast(textStrong, surface).toFixed(2)}:1`);
  ok("次要文字 ≥ 4.5:1", contrast(textMuted, surface) >= 4.5, `${contrast(textMuted, surface).toFixed(2)}:1`);
  ok("占位文字 ≥ 3:1（非正文）", contrast(textSubtle, surface) >= 3, `${contrast(textSubtle, surface).toFixed(2)}:1`);
  // 主色在黑底上的可读性：这是亮色 #c20c0c 必须提亮的原因
  ok("主色在深色底 ≥ 4.5:1", contrast(red, surface) >= 4.5, `${contrast(red, surface).toFixed(2)}:1`);
  ok(
    "亮色主色 #c20c0c 在深色底确实不达标（说明必须提亮）",
    contrast("#c20c0c", surface) < 4.5,
    `${contrast("#c20c0c", surface).toFixed(2)}:1`
  );
}

console.log("深色模式 · 默认不启用");
{
  const page = read("src/app/page.tsx");
  ok(
    "只在 ?scheme= 显式指定时设置属性",
    page.includes('get("scheme")') && page.includes("data-holo-scheme"),
    "深色不能由系统偏好自动开启"
  );
  const css = read("src/app/globals.css");
  ok(
    "没有 prefers-color-scheme 自动切换",
    !css.includes("prefers-color-scheme: dark"),
    "转换未完成前不允许自动切换"
  );
}

console.log(`\n深色模式令牌: ${pass} 通过, ${fail} 失败`);
console.log(`字面色值剩余 ${total} 处 / ${perFile.length} 个文件`);
if (fail > 0) process.exit(1);
