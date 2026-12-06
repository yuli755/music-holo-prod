/**
 * 可访问性令牌 —— 对比度与底部安全区回归测试
 *
 * 三类断言：
 *  1. globals.css 里的文字令牌对列表实际用到的三种底色都 ≥ 4.5:1（WCAG AA 正文）
 *  2. TrackList 不再出现此前的低对比度字面量（防止改回去）
 *  3. --holo-mobile-nav-h 定义在 :root，而不是只写在 nav 内联样式里
 *     （播放条是兄弟节点，内联变量它读不到，会导致两者重叠）
 */

import { readFileSync } from "node:fs";

const src = (p) => new URL(`../../../${p}`, import.meta.url);

let pass = 0;
let fail = 0;

function ok(name, cond, detail = "") {
  if (cond) pass += 1;
  else {
    fail += 1;
    console.log(`  失败: ${name}${detail ? ` :: ${detail}` : ""}`);
  }
}

/* ---------- WCAG 相对亮度 ---------- */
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

/* ---------- 读取真实源码 ---------- */
const globals = readFileSync(src("src/app/globals.css"), "utf8");
const trackList = readFileSync(src("src/components/netease/TrackList.tsx"), "utf8");
const nav = readFileSync(src("src/components/netease/MobileBottomNav.tsx"), "utf8");
const player = readFileSync(src("src/components/netease/PlayerBar.tsx"), "utf8");

const readVar = (css, name) => {
  const m = css.match(new RegExp(`--${name}\\s*:\\s*(#[0-9a-fA-F]{6})`));
  return m ? m[1] : null;
};

console.log("可访问性 · 文字令牌对比度");
{
  const muted = readVar(globals, "holo-text-muted");
  ok("--holo-text-muted 已定义", !!muted, String(muted));

  // TrackList 用到的三种行底色
  const backgrounds = ["#ffffff", "#fafbff", "#fff5f6"];
  for (const bg of backgrounds) {
    const ratio = contrast(muted, bg);
    ok(
      `--holo-text-muted 在 ${bg} 上 ≥ 4.5:1`,
      ratio >= 4.5,
      `${ratio.toFixed(2)}:1`
    );
  }
}

console.log("可访问性 · TrackList 不再使用低对比度字面量");
{
  // #9a9dab 2.70 / #b6b9c6 1.95 / #c3c6d4 1.70 / #b0b3c2 1.86 / #b0b3c0 2.09
  const banned = ["#9a9dab", "#b6b9c6", "#c3c6d4", "#b0b3c2", "#b0b3c0", "#a5a8b5", "#898d9e"];
  for (const color of banned) {
    ok(`TrackList 不含 ${color}`, !trackList.includes(color));
  }
  const used = (trackList.match(/var\(--holo-text-muted\)/g) || []).length;
  ok("TrackList 实际引用了令牌（≥6 处）", used >= 6, `实际 ${used}`);
}

console.log("可访问性 · 底部导航高度变量作用域");
{
  const navH = globals.match(/--holo-mobile-nav-h\s*:\s*([^;]+);/);
  ok("--holo-mobile-nav-h 定义在 globals.css", !!navH, String(navH && navH[1].trim()));
  ok(
    "含 safe-area-inset-bottom",
    !!navH && navH[1].includes("env(safe-area-inset-bottom"),
    String(navH && navH[1].trim())
  );
  ok(
    "MobileBottomNav 不再用内联样式声明该变量",
    !nav.includes('"--holo-mobile-nav-h"'),
    "内联变量只作用于 nav 自身，兄弟节点读不到"
  );
  ok(
    "PlayerBar 读取同一变量",
    player.includes("var(--holo-mobile-nav-h"),
    "播放条需要用它对齐导航顶部"
  );
  ok(
    "PlayerBar 不再叠加底部内边距",
    !player.includes("pb-[env(safe-area-inset-bottom"),
    "导航已含安全区，二次叠加会把内容压进固定高度里"
  );
}

console.log("可访问性 · 失败曲目的诊断入口");
{
  const sheet = readFileSync(src("src/components/netease/TrackActionSheet.tsx"), "utf8");
  // 行内 14px 三角曾经是按钮：p-1.5 + 3.5 图标 = 26px 热区，手指点不中。
  // 现在行内只做视觉标记，入口收进「更多」面板第一行（44px）。
  ok("TrackList 的失败标记不再是按钮", !trackList.includes("onShowFailure"), "14px 图标不能当点击目标");
  ok(
    "TrackList 的失败标记仍可被读屏识别",
    /role="img"\s+aria-label="解析失败"/.test(trackList),
    "视觉提示保留，语义也保留"
  );
  ok("操作面板接入了失败行", sheet.includes("onShowFailure") && sheet.includes('id: "failure"'), "");
  ok(
    "操作面板每行高度 ≥44px",
    sheet.includes("min-h-11 w-full"),
    "Android 48dp / iOS 44pt"
  );
  ok(
    "失败行用深色可读的 rose-700",
    sheet.includes("text-rose-700"),
    "rose-500/600 在深色底不足 4.5:1；rose-700 有集中覆盖"
  );
}

console.log(`\n可访问性: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
