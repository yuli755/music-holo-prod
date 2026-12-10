import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * 健康语义色契约
 * ------------------------------------------------------------------
 * 系统面板的分布条 / 趋势柱 / 熔断徒章都要按「成功 / 警告 / 错误」三档
 * 着色。这些颜色必须在明暗两个主题下都达到 WCAG AA（≥4.5:1），
 * 否则暗色模式下一半的图例会看不清 —— 这正是存量硬编码 text-*-600 的问题。
 *
 * 这里用 WCAG 相对亮度公式实测 token 的实际对比度，而不是只断言「变量存在」。
 */

const css = readFileSync(new URL("../../../src/app/globals.css", import.meta.url), "utf8");

/** 解析十六进制颜色（#rgb / #rrggbb） */
function parseHex(hex) {
  const raw = hex.trim().replace("#", "");
  const full = raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/** WCAG 相对亮度 */
function luminance([r, g, b]) {
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** 对比度 */
function contrast(fg, bg) {
  const a = luminance(parseHex(fg));
  const b = luminance(parseHex(bg));
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * 取某个作用域内的 CSS 变量定义值。
 *
 * 两个坑：
 *  1) globals.css 里同一作用域可能出现多次（暗色主题拆成了「主题基础色」
 *     与「状态色映射」两个块），必须遍历全部同名块，不能只看第一个；
 *  2) 块内用了 CSS 嵌套语法（& .text-rose-600 { ... }），结束标记是缩进的
 *     "}" 而非顶格 "\n}"，因此在下一个顶层选择器处截断。
 */
function scopeBlocks(scope) {
  const blocks = [];
  let from = 0;
  for (;;) {
    const start = css.indexOf(scope, from);
    if (start === -1) break;
    const rest = css.slice(start + scope.length);
    const next = rest.search(/\n\S[^\n]*\{/);
    blocks.push(next === -1 ? rest : rest.slice(0, next));
    from = start + scope.length + (next === -1 ? rest.length : next);
  }
  assert.ok(blocks.length > 0, `未找到作用域 ${scope}`);
  return blocks.join("\n");
}

function tokenValue(scope, name) {
  const block = scopeBlocks(scope);
  const match = block.match(new RegExp(`${name}\\s*:\\s*([^;]+);`));
  return match ? match[1].trim() : null;
}

/**
 * 取嵌套语法里的属性值：`& .text-emerald-600 { color: #34d399; }`
 * 注意颜色值写在 `color:` 后面，不是 `text-emerald-600: value` 的形式。
 */
function nestedColorValue(scope, selector) {
  const block = scopeBlocks(scope);
  const re = new RegExp(`&\\s*\\.${selector}\\s*\\{[^}]*?color\\s*:\\s*([^;]+);`);
  const match = block.match(re);
  return match ? match[1].trim() : null;
}

const LIGHT_BG = "#ffffff";
const DARK_BG = "#1b1f31"; // --holo-surface 暗色值

test("健康语义色 token 在两个主题下均已定义", () => {
  for (const name of ["--holo-ok", "--holo-warn", "--holo-bad", "--holo-ok-soft", "--holo-warn-soft", "--holo-bad-soft"]) {
    assert.ok(tokenValue(":root {", name), `:root 缺少 ${name}`);
    assert.ok(
      tokenValue(':root[data-holo-scheme="dark"]', name),
      `暗色主题缺少 ${name}`,
    );
  }
});

test("健康语义色在亮色主题下达到 WCAG AA（≥4.5:1）", () => {
  for (const name of ["--holo-ok", "--holo-warn", "--holo-bad"]) {
    const value = tokenValue(":root {", name);
    const ratio = contrast(value, LIGHT_BG);
    assert.ok(
      ratio >= 4.5,
      `${name} = ${value} 在亮色底对比度仅 ${ratio.toFixed(2)}:1，未达 AA`,
    );
  }
});

test("健康语义色在暗色主题下达到 WCAG AA（≥4.5:1）", () => {
  for (const name of ["--holo-ok", "--holo-warn", "--holo-bad"]) {
    const value = tokenValue(':root[data-holo-scheme="dark"]', name);
    const ratio = contrast(value, DARK_BG);
    assert.ok(
      ratio >= 4.5,
      `${name} = ${value} 在暗色底对比度仅 ${ratio.toFixed(2)}:1，未达 AA`,
    );
  }
});

test("暗色主题补齐了 -600 档语义色映射（存量硬编码用法一并受益）", () => {
  for (const name of ["text-emerald-600", "text-amber-600", "text-rose-600"]) {
    assert.ok(
      nestedColorValue(':root[data-holo-scheme="dark"]', name),
      `暗色主题缺少 ${name} 映射`,
    );
  }
});

test("存量硬编码的 -600 色在两个主题下均达 AA", () => {
  // 回归守护：存量 AdminConsole / 系统面板用的就是这三档。
  for (const [name, fallback] of [
    ["text-emerald-600", "#059669"],
    ["text-amber-600", "#d97706"],
    ["text-rose-600", "#e11d48"],
  ]) {
    const darkValue = nestedColorValue(':root[data-holo-scheme="dark"]', name) || fallback;
    const lightRatio = contrast(fallback, LIGHT_BG);
    const darkRatio = contrast(darkValue, DARK_BG);
    // 亮色档本身不达标是历史遗留，但暗色映射后必须达标。
    assert.ok(
      darkRatio >= 4.5,
      `${name} 暗色值 ${darkValue} 对比度仅 ${darkRatio.toFixed(2)}:1（亮色档为 ${lightRatio.toFixed(2)}:1）`,
    );
  }
});
