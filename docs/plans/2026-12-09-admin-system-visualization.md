# 系统面板可视化改造 · 实现计划

> **For implementer:** 严格 TDD：先写失败测试并确认失败，再写最小实现，再跑目标测试与全量回归。
> 设计文档：`docs/plans/2026-12-09-admin-system-visualization-design.md`

**Goal:** 把 `/admin/system` 的健康数据从纯文本列表升级为可视化呈现（分布条 / 趋势柱 / 熔断徽章 / 端点行内条），颜色走语义 token 以修复明暗两主题的对比度缺陷，**零新增依赖**。

**Architecture:** 新增纯展示组件 `src/components/admin/HealthVisuals.tsx`（无状态、无副作用，仅接收 props）；新增语义色 token 到 `globals.css` 并补齐存量 `-600` 档暗色映射；`src/app/admin/system/page.tsx` 仅做接线替换，保留全部现有文案与 testid。后端零改动。

**Tech Stack:** Next.js 16 App Router、React 19、Tailwind CSS 4、CSS 变量 token、lucide-react 图标、Node Test Runner。

---

### Task 1：健康语义色 token（暗色对比度修复）

**Files:**
- 修改 `src/app/globals.css`
- 新增 `operations-deployment/deploy/tests/healthSemantics.test.mjs`

1. **先写失败测试**，断言：
   - `:root` 中存在 `--holo-ok` / `--holo-warn` / `--holo-bad` 及其 `-soft` 变体；
   - `[data-holo-scheme="dark"]` 区块中这三个 token 均有定义（值与亮色不同）；
   - 暗色区块补齐了 `text-emerald-600` / `text-amber-600` / `text-rose-600` 映射；
   - **对比度实测**：测试内用 WCAG 相对亮度公式计算三色在亮色底 `#ffffff`
     与暗色底 `#1b1f31` 上的对比度，均 ≥4.5:1。
2. 运行确认失败。
3. 实现：在 `:root` 加亮色值（emerald-700 / amber-700 / rose-700 级别），
   在 `[data-holo-scheme="dark"]` 加暗色值（emerald-400 / amber-400 / rose-400 级别），
   并补 `-600` 档暗色映射。
4. 运行确认通过。

### Task 2：`HealthDistributionBars`（平台 / 音质分布）

**Files:**
- 新增 `src/components/admin/HealthVisuals.tsx`
- 新增 `operations-deployment/deploy/tests/healthVisuals.test.mjs`

1. **先写失败测试**（源码契约级，与项目既有测试风格一致）：
   - 组件导出且名为 `HealthDistributionBars`；
   - 渲染堆叠条：成功段宽度取 `successRate`、失败段取 `100 - successRate`；
   - 成功率分级用语义 token（`<70` → `--holo-bad`，`70–90` → `--holo-warn`，`≥90` → `--holo-ok`）；
   - 每行带 `title` 明细（成功率 / 次数 / P95）；
   - 列表为空时渲染空态文案。
2. 运行确认失败。
3. 实现最小可用组件（纯 CSS flex 条，不引入 SVG 图表库）。
4. 运行确认通过。

### Task 3：`HealthTrendChart`（健康趋势 + 7/30 天切换）

**Files:**
- 修改 `src/components/admin/HealthVisuals.tsx`
- 修改 `operations-deployment/deploy/tests/healthVisuals.test.mjs`

1. **先写失败测试**：
   - 导出 `HealthTrendChart`；
   - 柱高由 `successRate` 决定（断言 100% / 50% / 0% 三档对应不同高度类）；
   - 提供 `trend7d` / `trend30d` 两组数据并渲染切换控件；
   - 空态文案存在。
2. 运行确认失败。
3. 实现：内部 `useState` 管理窗口切换（`7` / `30`），柱状用 flex + 百分比高度。
4. 运行确认通过。

### Task 4：`CircuitBadges` 与 `EndpointHealthRows`

**Files:**
- 修改 `src/components/admin/HealthVisuals.tsx`
- 修改 `operations-deployment/deploy/tests/healthVisuals.test.mjs`

1. **先写失败测试**：
   - `CircuitBadges`：`open` → `--holo-bad` + `ShieldAlert`；`closed` → `--holo-ok` + `ShieldCheck`；
     展示 failures 次数；空态文案存在。
   - `EndpointHealthRows`：每行含成功率条、延迟值、最后错误摘要；空态文案存在。
2. 运行确认失败。
3. 实现。
4. 运行确认通过。

### Task 5：接入系统面板

**Files:**
- 修改 `src/app/admin/system/page.tsx`

1. 保留顶部四张卡片与「公网注册策略」「部署建议」区块不动。
2. 把四个文本区块替换为对应组件：
   - 「按平台 / 音质分布」→ `<HealthDistributionBars items={data.health.dimensions} />`
   - 「健康趋势（7 天）」→ `<HealthTrendChart trend7d={...} trend30d={...} />`
   - 「熔断状态」→ `<CircuitBadges items={data.health.circuits} />`
   - 「音源/端点健康」→ `<EndpointHealthRows items={data.health.endpoints} />`
3. **保留原区块标题文案**（`按平台 / 音质分布（近 24 小时）` 等），
   以免 `probe-admin-panels.mjs` 的断言失效。
4. 顶部卡片的状态色改为走语义 token（数据库正常 → `--holo-ok`）。

### Task 6：浏览器验收

**Files:**
- 修改 `quality-verification/verify/probe-admin-panels.mjs`

1. 扩展探针：
   - 断言页面存在分布条、趋势柱、熔断徽章的 `data-testid`；
   - 断言明暗两主题下均无 JS 异常、无失败请求；
   - 截图存入 `artifacts/`（不入库）。
2. 运行确认通过。

### Task 7：回归与收尾

1. 全量 `npm test` 零失败；
2. `npx tsc --noEmit` 通过；
3. `npx eslint` 对改动文件通过；
4. 对比度脚本复测三色两主题均 ≥4.5:1；
5. 确认 `package.json` 的 `dependencies` **零新增**；
6. 更新设计文档的「实施结果」章节；
7. 提交（提交信息：`feat(admin): 系统面板健康数据可视化`）。

---

## 实施结果（待填写）

<!-- 由执行者补充：实际改动、验收数据、遗留问题 -->
