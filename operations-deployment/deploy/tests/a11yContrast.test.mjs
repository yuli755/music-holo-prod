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

console.log("可访问性 · 文字选区在深色下可读");
{
  // 浅色的「红底深红字」叠在深色页底上只有 1.36:1：选中之后文字反而看不见。
  const darkSel = globals.match(/:root\[data-holo-scheme="dark"\] ::selection\s*{([^}]+)}/);
  ok("深色有独立的 ::selection 取值", !!darkSel);
  const body = darkSel ? darkSel[1] : "";
  ok("深色选区使用正文色", body.includes("var(--holo-text-strong)"), body.trim());
  ok(
    "深色选区底色来自主题色",
    /color-mix\(in srgb, var\(--holo-red\) 35%, transparent\)/.test(body),
    "换棱镜 / 极光主题时选区也要跟着换色相"
  );

  // 按 35% 叠在深色页底上复算三种主题，正文色必须仍然 ≥4.5:1
  // 注意：必须取深色块里的 --holo-surface；readVar 会先命中 :root 的浅色取值。
  const darkBlock = globals.slice(globals.indexOf('[data-holo-scheme="dark"] {'));
  const surface = (darkBlock.match(/--holo-surface\s*:\s*(#[0-9a-fA-F]{6})/) || [])[1] || "#1b1f31";
  const textStrong = (darkBlock.match(/--holo-text-strong\s*:\s*(#[0-9a-fA-F]{6})/) || [])[1] || "#eef0f8";
  const strong = textStrong;
  const mixWhite = (hex, pct) => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v * pct + 255 * (1 - pct));
  };
  const blend = (fg, a, bgHex) => {
    const n = parseInt(bgHex.slice(1), 16);
    const bg = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    return fg.map((v, i) => v * a + bg[i] * (1 - a));
  };
  const toHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  const themes = [...globals.matchAll(/:root\[data-holo-theme="(\w+)"\]\s*{\s*--holo-red-base:\s*(#[0-9a-fA-F]{6})/g)];
  ok("读到三个主题基础色", themes.length === 3, String(themes.length));
  for (const [, id, base] of themes) {
    const lit = mixWhite(base, 0.55); // 深色主色 = base 混 55% 白
    const selBg = toHex(blend(lit, 0.35, surface.startsWith("#") ? surface : "#1b1f31"));
    const ratio = contrast(strong, selBg);
    ok(`主题「${id}」深色选区 ≥4.5:1`, ratio >= 4.5, `${strong} on ${selBg} → ${ratio.toFixed(2)}:1`);
  }
}

console.log("可访问性 · 桌面列表行可用键盘播放");
{
  // li 上有 tabIndex=0，但此前没有 onKeyDown —— 能聚焦、回车没反应。
  ok("TrackList 行绑定了 Enter/Space", /e\.key==="Enter"\|\|e\.key===" "/.test(trackList), "");
  ok(
    "行内按钮的回车不会误触播放",
    trackList.includes("e.target!==e.currentTarget"),
    "否则在收藏按钮上按 Space 会同时播放"
  );
  ok("行有读屏名称", /aria-label=\{`播放 \$\{t\.name\}`\}/.test(trackList), "");

  // 同一个坑在歌词舞台也存在：舞台的「空格 = 播放/暂停」曾无条件接管，
  // 舞台里的收藏 / 关闭按钮用键盘激活不了。两处都要让位给控件。
  const pageSrc = readFileSync(src("src/app/page.tsx"), "utf8");
  const stage = readFileSync(src("src/components/netease/LyricStage.tsx"), "utf8");
  ok(
    "全局空格快捷键让位给焦点控件",
    pageSrc.includes("inControl") && pageSrc.includes('e.key.startsWith("Arrow")'),
    "page.tsx"
  );
  ok(
    "歌词舞台的空格同样让位给控件",
    stage.includes("inControl") && /!inControl/.test(stage),
    "LyricStage.tsx"
  );
}

console.log(`\n可访问性: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
