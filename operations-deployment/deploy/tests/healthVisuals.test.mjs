import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * 系统面板健康可视化组件契约
 * ------------------------------------------------------------------
 * 这些组件把纯文本列表升级为「一眼可见异常」：分布堆叠条、趋势柱、
 * 熔断徽章、端点行内成功率条。
 *
 * 契约锁三件事：
 *   1) 组件存在且导出名稳定（页面靠它接线）；
 *   2) 数值映射正确（条宽=成功率、柱高=成功率、状态→颜色/图标）；
 *   3) 颜色一律走 --holo-* 语义 token，不硬编码色值（暗色模式不瞎）。
 */

const sourcePath = new URL("../../../src/components/admin/HealthVisuals.tsx", import.meta.url);
const source = existsSync(sourcePath) ? readFileSync(sourcePath, "utf8") : "";

test("可视化组件文件存在并导出四个组件", () => {
  assert.equal(existsSync(sourcePath), true, "缺少 HealthVisuals.tsx");
  for (const name of [
    "HealthDistributionBars",
    "HealthTrendChart",
    "CircuitBadges",
    "EndpointHealthRows",
  ]) {
    assert.match(source, new RegExp(`export function ${name}\\b`), `缺少导出 ${name}`);
  }
});

test("成功率分级统一走语义 token，不硬编码色值", () => {
  assert.match(source, /--holo-ok/);
  assert.match(source, /--holo-warn/);
  assert.match(source, /--holo-bad/);
  // 不允许出现 tailwind 的固定语义色（那是暗色模式对比度缺陷的根源）
  assert.doesNotMatch(source, /text-(emerald|amber|rose)-\d{3}/);
  assert.doesNotMatch(source, /bg-(emerald|amber|rose)-\d{3}/);
  assert.doesNotMatch(source, /border-(emerald|amber|rose)-\d{3}/);
});

test("分布条按成功率分段，且分级阈值为 70 / 90", () => {
  assert.match(source, /successRate/);
  assert.match(source, />=\s*90|successRate\s*>=\s*90/);
  assert.match(source, />=\s*70|successRate\s*>=\s*70/);
  // 堆叠：成功段 + 失败段
  assert.match(source, /100\s*-\s*/);
});

test("趋势图柱高由成功率决定，并提供 7 / 30 天切换", () => {
  assert.match(source, /trend7d/);
  assert.match(source, /trend30d/);
  assert.match(source, /useState/);
  // 柱高用百分比表达
  assert.match(source, /height.*%|style=\{\{[^}]*height/);
});

test("熔断徽章按状态映射图标与语义色", () => {
  assert.match(source, /ShieldCheck/);
  assert.match(source, /ShieldAlert/);
  // 状态只有 open / closed 两种（见 src/lib/healthEvents.ts 的 circuitSummary）。
  // 断言「两种状态都被显式处理」，而不是要求字面量 closed 出现在源码里 ——
  // 实现可以写成三元判断，不该被断言绑死写法。
  assert.match(source, /"open"/);
  assert.match(source, /ShieldAlert\s*:\s*ShieldCheck|ShieldAlert\s*:\s*ShieldCheck/);
  assert.match(source, /tone[^\n]*\?\s*"bad"\s*:\s*"ok"/);
});

test("端点行包含成功率条、延迟与最后错误", () => {
  assert.match(source, /avgLatency/);
  assert.match(source, /lastError/);
  assert.match(source, /successRate/);
});

test("四个组件都有空态处理", () => {
  const emptyStates = source.match(/暂无/g) || [];
  assert.ok(emptyStates.length >= 4, `空态文案不足（找到 ${emptyStates.length} 处，应至少 4 处）`);
});

test("组件提供可被探针定位的 data-testid", () => {
  for (const id of [
    "health-distribution",
    "health-trend",
    "health-circuits",
    "health-endpoints",
  ]) {
    assert.match(source, new RegExp(id), `缺少 data-testid ${id}`);
  }
});

test("空态时容器仍然渲染（探针与自动化需稳定定位区块）", () => {
  // 反例：早先 CircuitBadges 在空态直接 return 空态文案，导致
  // data-testid 容器消失，探针在「无熔断」的生产环境下误判为缺失。
  // 每个组件的 data-testid 必须落在条件渲染之外。
  for (const fn of [
    "HealthDistributionBars",
    "HealthTrendChart",
    "CircuitBadges",
    "EndpointHealthRows",
  ]) {
    const start = source.indexOf(`export function ${fn}`);
    assert.notEqual(start, -1, `缺少 ${fn}`);
    // 函数体到下一个顶层 export function 为止
    const nextExport = source.indexOf("\nexport function", start + 1);
    const body = source.slice(start, nextExport === -1 ? source.length : nextExport);
    const testid = body.match(/data-testid="([^"]+)"/);
    assert.ok(testid, `${fn} 缺少 data-testid`);
    // 容器必须出现在「空态分支」之前
    const emptyBranch = body.indexOf("!items?.length");
    if (emptyBranch !== -1) {
      assert.ok(
        testid.index < emptyBranch,
        `${fn} 的 data-testid 容器在空态分支之后，会导致空态下区块消失`,
      );
    }
  }
});
