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
/** 纯白底（不含 /xx 透明度的叠加层）：深色下同样是「一半黑一半白」的来源。
 *  `dark:bg-white` 不算 —— 它恰恰是「深色下刻意保持白色」的正确写法。 */
const WHITE_BG = /(?<!dark:)\bbg-white\b(?!\/)/g;

/**
 * 白名单：坐在品牌渐变或白色药丸上的颜色，刻意不跟随主题。
 * 每一条都要有理由 —— 否则就是漏转。
 */
const ALLOWED = {
  "src/components/netease/NeteaseHeader.tsx": [
    "text-[#9a6370]", // 搜索图标，坐在始终保持白色的输入药丸里
    "text-[#ad101c]", // 登录按钮文字，坐在品牌渐变上的白色药丸里
  ],
  "src/app/page.tsx": [
    // 三条状态提示条：浅色 tint 底配深色字，右侧同位置有成对的 dark: 变体
    "text-[#7a3b47]",
    "text-[#3d5a78]",
    "text-[#765d33]",
    "text-[#6b5837]",
  ],
  "src/components/ui/index.tsx": [
    "bg-[#2f3246]", // info Toast 始终是深色浮条配白字，两种主题下表现一致
    "bg-[#10121f]", // 弹层遮罩（带 /55 透明度），两种主题都需要压暗背景
  ],

  /* ---- 以下都是「本来就永远是深色」的沉浸场景，不随主题变化 ---- */

  "src/components/netease/LyricStage.tsx": [
    "bg-[#0b0c16]", // 歌词舞台底：全屏沉浸页，亮色主题下也是深色
    "bg-[#111]",    // 舞台内层渐变端点
    "text-[#ff4d4d]", // 舞台内的错误提示（深底红字）
  ],
  "src/components/netease/StageQueueSheet.tsx": ["bg-[#12131f]"], // 舞台队列抽屉，跟随舞台深色
  "src/components/netease/LyricPosterModal.tsx": [
    "bg-[#12101a]", // 海报弹层底
    "text-[#12101a]", // 海报模板条上的「选中」文字（白底胶囊）
  ],
  "src/components/netease/FloatingLyric.tsx": [
    "bg-[#0d1222]", "bg-[#101423]", "bg-[#0c1020]", // 桌面歌词悬浮窗：压在其它 App 之上，必须深底
  ],
  "src/components/dev/StageProbe.tsx": ["bg-[#0b0c16]"], // 舞台探针面板，跟随舞台
  "src/components/LocalPlayerApp.tsx": ["bg-[#0b0d1a]"], // 本地播放器独立页，全屏深色
  "src/components/FirstRunGuide.tsx": ["bg-[#0b0d1a]"], // 首次引导沉浸遮罩，全屏深色
  "src/components/PwaPrompts.tsx": [
    "bg-[#1b1d2b]", // 安装/更新浮条：深底白字，两种主题都清晰
    "text-[#1b1d2b]", // 上述浮条里「刷新」按钮的文字（白底）
  ],
  "src/components/ui/SwipeRow.tsx": [
    "bg-[#ff4d4d]", // 左滑「删除」动作条：白字拖在彩色底上，与主题无关
    "bg-[#5b6070]", // 左滑中性动作条（字面语义就是灰底白字）
  ],
  "src/components/netease/CommentsPanel.tsx": [
    "text-[#7bb7ff]", "text-[#ff6b3d]", "text-[#ff4d4d]", // 评论表情的固定色板
  ],
  "src/components/netease/RadarAndRoaming.tsx": [
    "text-[#0c1829]", // 青色渐变按钮上的深字（青底必须配深字，深浅主题都一样）
  ],

  /* ---- 代码编辑器：两套主题下都是「黑底彩字」 ---- */

  "src/components/netease/SourceHubDrawer.tsx": [
    "border-[#292929]", "bg-[#171717]", "text-[#ff6b6b]", // 终端风代码框
  ],
  "src/components/netease/AuditionBench.tsx": [
    "border-[#292929]", "bg-[#171717]", "text-[#ff6b6b]",
  ],
  "src/components/ResolveDiagnosticsModal.tsx": [
    "bg-[#171717]", "text-[#ff6b6b]", // 诊断 JSON 视图
  ],
};

function walk(dir, out = []) {
  const abs = new URL(dir, root);
  for (const name of readdirSync(abs)) {
    // 统一用正斜杠，否则 Windows 下路径与白名单键对不上
    const rel = `${dir}/${name}`;
    const st = statSync(new URL(rel, root));
    if (st.isDirectory()) walk(rel, out);
    else if (name.endsWith(".tsx")) out.push(rel);
  }
  return out;
}

const files = [...walk("src/components"), ...walk("src/app")];
const scanned = files.map((f) => {
  const src = read(f);
  const all = src.match(LITERAL) || [];
  const hits = all.filter((h) => !(ALLOWED[f] || []).includes(h));
  return { f, n: hits.length, raw: all.length, white: (src.match(WHITE_BG) || []).length };
});
const perFile = scanned.filter((x) => x.n > 0);
const total = perFile.reduce((s, x) => s + x.n, 0);
const whiteTotal = scanned.reduce((s, x) => s + x.white, 0);
const converted = scanned.filter((x) => x.n === 0);

console.log("深色模式 · 字面色值棘轮");
{
  // 基线随每批转换下调：只能往下走。
  // 1000 → 849（批 1：page.tsx / NeteaseHeader / PlayerBar / MobileBottomNav 令牌化）
  // → 842（批 1 补：状态提示条的 dark: 变体）
  // → 666（批 2）→ 320（批 3：设置页与弹层）
  const BASELINE = 0;
  ok(`字面色值总数不超过基线 ${BASELINE}`, total <= BASELINE, `实际 ${total}`);
  ok("TrackList 已完全令牌化", !perFile.some((x) => x.f.endsWith("TrackList.tsx")));
  ok("主壳层已无字面色值", !perFile.some((x) => /(?:^|[\\/])(page\.tsx|NeteaseHeader\.tsx|PlayerBar\.tsx|MobileBottomNav\.tsx)$/.test(x.f) && x.n > 0));
  ok("列表与卡片已无字面色值", !perFile.some((x) => /(?:^|[\\/])(ui\/index\.tsx|PlaylistSquare\.tsx|ArtistSquare\.tsx|StyleSquare\.tsx|ChartTabs\.tsx|ChannelQuickNav\.tsx|PersonalizedRecs\.tsx)$/.test(x.f) && x.n > 0));
  ok("已转换文件数 ≥ 5", converted.length >= 5, `${converted.length} 个文件已无字面色值`);

  // 第二条棘轮：纯白底。和字面色值一样只能往下走。
  const WHITE_BASELINE = 5;  // 剩下的 5 处都是「彩色底上的白点」：eq 频谱条、滑块圆点、勾选圆点
  ok(`bg-white 不超过基线 ${WHITE_BASELINE}`, whiteTotal <= WHITE_BASELINE, `实际 ${whiteTotal}`);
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

  ok("深色块已定义 surface", !!surface, String(surface));
  ok("正文 ≥ 4.5:1", contrast(textStrong, surface) >= 4.5, `${contrast(textStrong, surface).toFixed(2)}:1`);
  ok("次要文字 ≥ 4.5:1", contrast(textMuted, surface) >= 4.5, `${contrast(textMuted, surface).toFixed(2)}:1`);
  // 占位文字也承载信息（空态提示），同样按 4.5 要求；
  // 只在三种深底里最亮的 surface-hover 上验证，确保最坏情况也达标。
  const hover = grab("holo-surface-hover");
  ok("占位文字 ≥ 4.5:1（最亮的悬停底）", hover && contrast(textSubtle, hover) >= 4.5, `${hover ? contrast(textSubtle, hover).toFixed(2) : "?"}:1`);
  ok(
    "亮色主色 #c20c0c 在深色底确实不达标（说明必须提亮）",
    contrast("#c20c0c", surface) < 4.5,
    `${contrast("#c20c0c", surface).toFixed(2)}:1`
  );
}

console.log("深色模式 · 主题色在深色下提亮");
{
  const css = read("src/app/globals.css");
  const darkBlock = css.slice(css.indexOf('[data-holo-scheme="dark"] {'));
  const surface = darkBlock.match(/--holo-surface\s*:\s*(#[0-9a-fA-F]{6})/)[1];

  // 深色主色 = color-mix(in srgb, var(--holo-red-base) 55%, white)
  // 这里把 55% 的混色在 JS 里复算一遍，对三个主题逐个验证 —— 只验 crimson
  // 会漏掉「用户选了棱镜/极光，深色下主题色不可读」的情况。
  const mixWithWhite = (hex, pct) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) =>
      Math.round(v * pct + 255 * (1 - pct)).toString(16).padStart(2, "0")
    );
    return `#${ch.join("")}`;
  };

  const themeBases = [...css.matchAll(/:root\[data-holo-theme="(\w+)"\]\s*{\s*--holo-red-base:\s*(#[0-9a-fA-F]{6})/g)]
    .map(([, id, hex]) => ({ id, hex }));
  ok("找到三个主题的基础色", themeBases.length === 3, themeBases.map((t) => t.id).join("/"));

  for (const { id, hex } of themeBases) {
    const lit = mixWithWhite(hex, 0.55);
    const ratio = contrast(lit, surface);
    ok(`主题「${id}」深色下主色 ≥ 4.5:1`, ratio >= 4.5, `${lit} → ${ratio.toFixed(2)}:1`);
  }

  // 主题色现在有两份定义：HOLO_THEMES（组件用）与 CSS 的 --holo-red-base（样式用）。
  // 漂移过一次（内联变量遮蔽深色覆盖），这里锁死两者一致。
  const themesTs = read("src/components/netease/HoloThemeSwitch.tsx");
  for (const { id, hex } of themeBases) {
    const m = themesTs.match(new RegExp(`id:\\s*"${id}"[\\s\\S]*?primary:\\s*"(#[0-9a-fA-F]{6})"`));
    ok(`主题「${id}」两处定义一致`, m && m[1].toLowerCase() === hex.toLowerCase(), `${m ? m[1] : "?"} vs ${hex}`);
  }
}

console.log("深色模式 · 开关接线");
{
  const page = read("src/app/page.tsx");
  const layout = read("src/app/layout.tsx");
  const sync = read("src/components/ColorSchemeSync.tsx");
  const settings = read("src/lib/settings.ts");
  const defaults = read("src/lib/defaultConfig.ts");

  ok("默认跟随系统", /colorScheme:\s*"system"/.test(defaults), "出厂值");
  ok("设置里有三态字段", settings.includes("HoloScheme") && settings.includes("colorScheme"), "system / light / dark");
  ok("首屏预置脚本挂在 <head>", layout.includes("COLOR_SCHEME_BOOTSTRAP"), "避免深色用户看到白闪");
  ok("运行时跟随设置与系统", sync.includes("prefers-color-scheme: dark") && page.includes("<ColorSchemeSync"), "");
  // ?scheme= 必须压过用户设置，否则「验收深色」会被浅色偏好覆盖，截图永远拍不出另一档
  ok(
    "?scheme= 在运行时优先于用户设置",
    sync.includes('get("scheme")') && /forced === "dark" \|\| forced === "light"/.test(sync),
    "验收入口"
  );
  ok(
    "?scheme= 在首屏脚本里也生效",
    sync.includes('q==="dark"||q==="light"'),
    "否则带参打开会先闪一下浅色"
  );
  ok(
    "页面不再重复处理 ?scheme",
    !page.includes('get("scheme")'),
    "只留 ColorSchemeSync 一处，避免两套逻辑分叉"
  );
  const css = read("src/app/globals.css");
  ok(
    "样式层不直接跟 prefers-color-scheme",
    !css.includes("prefers-color-scheme: dark"),
    "明暗只由 data-holo-scheme 决定，来源在 JS 里统一裁决"
  );
  // 深色下大面积浅色封面会"发光"，必须压暗；只压 img，不压占位渐变
  ok(
    "深色下封面图片降亮",
    /\[data-holo-scheme="dark"\]\s+\.holo-cover\s*>\s*img\s*\{[^}]*brightness\(0\.86\)/.test(css),
    "缺少 .holo-cover > img 的 brightness 规则"
  );
}

console.log(`\n深色模式令牌: ${pass} 通过, ${fail} 失败`);
console.log(`字面色值剩余 ${total} 处 / ${perFile.length} 个文件`);
if (fail > 0) process.exit(1);
