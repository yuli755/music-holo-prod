/**
 * 深色主题 · 对比度审计脚本
 *
 * 逐个视图打开，扫描两类问题：
 *   A. 深色模式下依然是大面积浅色底（「一块白」）
 *   B. 深色底上的深色文字（对比度 < 3:1）
 *
 * 这不是单元测试：它需要 dev server + 浏览器，属于验收脚本。
 * 用法：node quality-verification/verify/dark-contrast-audit.mjs [baseUrl]
 */

import { chromium } from "playwright";

const BASE = process.argv[2] || "http://localhost:3211";
const VIEWS = [
  ["discover", "/?scheme=dark"],
  ["library", "/?scheme=dark&view=library"],
  ["me", "/?scheme=dark&view=me"],
  ["settings", "/?scheme=dark&view=settings"],
];

/** 白色/浅色底 + 深色文字，两段都做。
 *  传入 selector 时只扫描该容器（用于弹层：底色由遮罩与面板自己决定）。 */
const SCAN = (rootSel) => {
  /**
   * 颜色解析：浏览器可能返回三种格式
   *   - rgb()/rgba()              —— 普通色值
   *   - oklab()/oklch()           —— Tailwind 4 对「颜色 + 透明度」工具类的输出
   *   - color(srgb r g b / a)     —— color-mix() 的计算结果，分量是 0~1 浮点
   *
   * 统一归一化成 { r, g, b, a }（0~255 + 0~1）。
   * oklab 在本项目里只出现在 `white/xx` 与 `black/xx` 上，按其亮度近似成灰即可。
   */
  const parse = (css) => {
    if (!css || css === "transparent") return null;

    if (css.startsWith("oklab") || css.startsWith("oklch")) {
      const m = css.match(/-?[\d.]+/g);
      if (!m) return null;
      const L = Number(m[0]); // 0(黑) ~ 1(白)
      const alpha = m.length > 3 ? Number(m[m.length - 1]) : 1;
      const v = Math.round(Math.min(1, Math.max(0, L)) * 255);
      return { r: v, g: v, b: v, a: Number.isFinite(alpha) ? alpha : 1 };
    }

    if (css.startsWith("color(")) {
      const m = css.match(/-?[\d.]+/g);
      if (!m) return null;
      const [r, g, b, a = 1] = m.map(Number);
      return { r: r * 255, g: g * 255, b: b * 255, a };
    }

    const m = css.match(/[\d.]+/g);
    if (!m) return null;
    const [r, g, b, a = 1] = m.map(Number);
    return { r, g, b, a };
  };

  const lum = ({ r, g, b }) => {
    const ch = (v) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  };

  /** 把半透明色叠加到父层上，得到真实可见色 */
  const blend = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  });

  /** 从元素往上找第一个有真实底色的祖先，逐层合成 */
  const resolveBg = (el) => {
    const stack = [];
    let e = el;
    while (e && e !== document.documentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c) stack.push(c);
      if (c && c.a >= 0.999) break;
      e = e.parentElement;
    }
    const page = parse(getComputedStyle(document.body).backgroundColor) || { r: 12, g: 14, b: 26, a: 1 };
    let base = { r: page.r, g: page.g, b: page.b, a: 1 };
    for (let i = stack.length - 1; i >= 0; i -= 1) base = blend(stack[i], base);
    return base;
  };

  const bright = [];
  const lowContrast = [];
  const scope = rootSel ? document.querySelector(rootSel) : document.body;
  if (!scope) return { bright, lowContrast, missing: true };

  for (const el of scope.querySelectorAll(rootSel ? "*" : "body *")) {
    const rect = el.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight) continue;
    if (rect.width < 40 || rect.height < 20) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") continue;

    const self = parse(cs.backgroundColor);
    const composite = resolveBg(el);
    /**
     * 品牌区（顶栏渐变、轮播图）里的白色药丸是刻意保留的：
     * 底色本身是高饱和彩色，白色控件在上面才看得清。
     * 判定方式：祖先里存在带 linear-gradient 背景的 header/section。
     */
    const inBrandArea = (() => {
      let e = el;
      while (e && e !== document.body) {
        const s = getComputedStyle(e);
        if (s.backgroundImage && s.backgroundImage.includes("linear-gradient")) return true;
        e = e.parentElement;
      }
      return false;
    })();

    // A. 大面积浅底：以「合成后的真实颜色」为准，
    //    这样 `bg-white/80` 这种半透明白板也能被抓到
    if (self && lum(composite) > 0.5 && rect.width >= 60 && rect.height >= 28 && !inBrandArea) {
      bright.push({
        bg: `rgb(${Math.round(composite.r)},${Math.round(composite.g)},${Math.round(composite.b)})`,
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        text: (el.textContent || "").trim().slice(0, 20),
      });
    }

    // B. 叶子节点的文字对比度
    if (el.children.length === 0) {
      const t = (el.textContent || "").trim();
      if (t.length < 2) continue;
      if (rect.width < 10 || rect.height < 6) continue;
      const rawFg = parse(cs.color);
      if (!rawFg) continue;
      const back = resolveBg(el);
      const fg = rawFg.a >= 0.999 ? rawFg : blend(rawFg, back);
      const [hi, lo] = [lum(fg), lum(back)].sort((x, y) => y - x);
      const ratio = (hi + 0.05) / (lo + 0.05);
      if (ratio < 3) {
        lowContrast.push({
          ratio: Number(ratio.toFixed(2)),
          color: `rgb(${Math.round(fg.r)},${Math.round(fg.g)},${Math.round(fg.b)})`,
          bg: `rgb(${Math.round(back.r)},${Math.round(back.g)},${Math.round(back.b)})`,
          text: t.slice(0, 24),
        });
      }
    }
  }
  return { bright, lowContrast };
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "zh-CN" });

let total = 0;
for (const [name, path] of VIEWS) {
  await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 45000 });
  await page.waitForTimeout(1200);
  const { bright, lowContrast } = await page.evaluate(SCAN);
  const issues = bright.length + lowContrast.length;
  total += issues;

  console.log(`\n[${name}] 浅底 ${bright.length} · 低对比 ${lowContrast.length}`);
  for (const b of bright.slice(0, 5)) console.log(`   白块 ${b.w}×${b.h} ${b.bg} 「${b.text}」`);
  for (const c of lowContrast.slice(0, 5)) console.log(`   ${c.ratio}:1 ${c.color} on ${c.bg} 「${c.text}」`);
}

/* ---------- 弹层：主视图扫不到的部分 ----------
 * 歌曲操作面板、音质面板这类浮层有自己的底色，且大量使用
 * surface / hover / active 三种令牌叠在一起，是深色下最容易出错的地方。
 * 这里从列表行真实点开，再只扫面板本身。 */
const OVERLAYS = [
  {
    name: "track-action-sheet",
    path: "/?scheme=dark&view=library",
    open: async (p) => {
      // 桌面版的 ⋮ 在 390px 下是 opacity-0（靠 hover 显形），要挑真正可见的那个
      const more = p.locator('button[aria-label^="更多操作"]:visible').first();
      if (await more.count()) await more.click();
    },
    scope: '[role="dialog"][aria-label="歌曲操作"]',
  },
  {
    name: "queue-drawer",
    path: "/?scheme=dark",
    open: async (p) => {
      const btn = p.locator('button[aria-label^="播放列表"]').first();
      if (await btn.count()) await btn.click();
    },
    // 队列抽屉的角色与标签由组件决定，扫整个 body 也能覆盖遮罩上的浮层
    scope: null,
  },
];

for (const ov of OVERLAYS) {
  await page.goto(BASE + ov.path, { waitUntil: "networkidle", timeout: 45000 });
  await page.waitForTimeout(900);
  await ov.open(page);
  await page.waitForTimeout(700);
  const { bright, lowContrast, missing } = await page.evaluate(SCAN, ov.scope);
  const issues = bright.length + lowContrast.length;
  total += issues;
  console.log(`\n[overlay:${ov.name}] 浅底 ${bright.length} · 低对比 ${lowContrast.length}${missing ? " · 未找到容器" : ""}`);
  for (const b of bright.slice(0, 5)) console.log(`   白块 ${b.w}×${b.h} ${b.bg} 「${b.text}」`);
  for (const c of lowContrast.slice(0, 5)) console.log(`   ${c.ratio}:1 ${c.color} on ${c.bg} 「${c.text}」`);
}

await browser.close();
console.log(`\n合计问题：${total}`);
// 品牌区（顶栏渐变、轮播图）里的白色控件已在扫描中排除，不算问题。
process.exit(total > 0 ? 1 : 0);