# 系统面板可视化改造 · 设计文档

> 日期：2026-12-09 ｜ 范围：`/admin/system` 管理控制台系统面板
> 状态：待实现（设计已确认）

## 1. 目标与问题

当前 `/admin/system` 面板用纯文本列表展示健康数据：

```
按平台 / 音质分布（近 24 小时）
unknown · - · playback          0% · 1 次 · P95 12ms
unknown · - · system          100% · 1 次 · P95 12ms

健康趋势（7 天）
2026-12-09                   成功率 50% · P50 12ms · P95 12ms
```

问题不在于「读不到」，而在于**必须逐行心算对比**才能发现异常：
0% 与 100% 并排时，读者要在两行文字之间做减法；而「哪个平台在挂」「趋势是在变好还是变坏」
这类判断，文字列表无法在一眼之内给出。

**目标**：把健康数据从「可读」提升到「一眼可见异常」，同时不引入新依赖、不破坏明暗双主题。

## 2. 约束

| 约束 | 事实 | 影响 |
|---|---|---|
| 零图表库 | `package.json` 无 recharts / chart.js / d3 / echarts | 不引入重型图表库 |
| 主题体系 | 已有 `--holo-*` CSS 变量 + 明暗双主题 | 颜色必须走 token，不能硬编码 |
| 语义色 | `globals.css` 已集中覆盖 rose/amber/emerald/sky 的暗色映射 | 新组件复用该机制 |
| 数据就绪 | API 已返回 `dimensions` / `trend7d` / `trend30d` / `circuits` / `endpoints` | **后端零改动** |
| 页面体量 | 单文件 54 行，无组件拆分 | 需要拆出可复用子组件 |

## 3. 方案选型

### 3.1 候选对比

| 方案 | 做法 | 优点 | 缺点 |
|---|---|---|---|
| **A. CSS 条形 + 图标**（选定） | flex 宽度条 / 迷你柱 / lucide 图标 | 零依赖、完全跟随 token、暗色自动适配、实现快 | 交互能力有限，无缩放 |
| B. 引入 recharts | 专业图表库 | tooltip/缩放开箱即用 | +~100KB 包体；React 19 兼容性存疑；不认 CSS 变量需额外适配；与项目「轻量自绘」风格冲突 |
| C. 手写 SVG 图表 | 自建折线/面积图 | 最灵活 | 坐标轴/刻度/hover 全要自己写，工作量约为 A 的 3 倍 |

### 3.2 选定 A 的理由

1. 项目现有图形元素（`HoloLogo`）就是手写 SVG 的轻量自绘风格，A 与之一致；
2. 当前数据密度（生产库仅 2 条健康事件、单日趋势）用 A 已足够表达；
3. 零新增依赖意味着不引入供应链风险与包体回归。

### 3.3 已确认的设计决策

| 决策点 | 选择 | 理由 |
|---|---|---|
| 趋势图主指标 | **成功率为主**，延迟用数字标注 | 成功率直接对应「有没有故障」；延迟作参考量级即可 |
| 时间窗口 | **7 / 30 天切换开关** | API 已有两组数据，切换成本低 |
| 配色 | **全部走 `--holo-*` token** | 见 §4 |

## 4. 颜色：为什么必须走 token

现有面板硬编码 `text-emerald-600` / `text-amber-600` / `text-rose-600`。
实测对比度（WCAG 相对亮度）：

| 色值 | 亮色底 (#fff) | 暗色底 (#1b1f31) | 判定 |
|---|---|---|---|
| emerald-600 | **3.77** ✗ | 4.33 △ | 亮色模式不合格 |
| amber-600 | **3.19** ✗ | 5.12 ○ | 亮色模式不合格 |
| rose-600 | 4.70 ○ | **3.47** ✗ | 暗色模式不合格 |

三个颜色**在两个主题下各有不合格项**，方向还相反（绿/琥珀亮色差、红暗色差）。
`globals.css` 的暗色映射只覆盖了 `-700`/`-800` 档位，`-600` 恰好落在覆盖之外。

**方案**：新增三个语义 token，在 `:root` 定义亮色值、在 `[data-holo-scheme="dark"]` 定义暗色值，
两个主题下均达到 WCAG AA（≥4.5:1）：

```
--holo-ok      成功（emerald 族）
--holo-warn    警告（amber 族）
--holo-bad     错误（rose 族）
--holo-ok-soft / --holo-warn-soft / --holo-bad-soft   对应浅底
```

配套在 `globals.css` 的暗色区块补齐 `-600` 档映射，让**存量**的 `-600` 用法
（如 `AdminConsole.tsx` 的状态色）一并受益 —— 这是修一处、受益全仓。

## 5. 组件设计

新增 `src/components/admin/HealthVisuals.tsx`，导出四个纯展示组件：

### 5.1 `HealthDistributionBars`（平台 / 音质分布）

```
┌──────────────────────────────────────────────┐
│ netease · atmos · resolve      92%  ▓▓▓▓▓░  │
│ qq     · 320k  · playback      45%  ▓▓░░░░  │
└──────────────────────────────────────────────┘
```

- 每行：维度标签（等宽字体，截断） + 成功率数字 + **堆叠横条**
- 横条 = 成功段（`--holo-ok`）+ 失败段（`--holo-bad`），宽度按占比
- 成功率 <70% 时数字用 `--holo-bad`，70–90% 用 `--holo-warn`，≥90% 用 `--holo-ok`
- 悬停显示 `title`：`平台 · 音质 · scope — 成功 92%（46/50）· P95 210ms`

### 5.2 `HealthTrendChart`（健康趋势）

```
成功率
100% ┤                        ▓▓
 50% ┤        ▓▓      ▓▓     ▓▓▓
  0% ┼──┬──┬──┬──┬──┬──┬──
     12-03  12-05  12-07  12-09
```

- 迷你柱状图：每天一根柱，**高度 = 成功率**，颜色按阈值取语义色
- 柱子下方标注日期（首/末/每隔若干根，避免拥挤）
- 悬停 `title`：`2026-12-09 — 成功率 50%（3/6）· P50 12ms · P95 12ms`
- 顶部有 **7 天 / 30 天** 切换分段控件
- 数据为空时显示空态文案（沿用现有「暂无趋势数据」）

### 5.3 `CircuitBadges`（熔断状态）

- 每个熔断项渲染为徽章：`ShieldCheck`（closed）/ `ShieldAlert`（open）图标 + 状态文字 + failures 次数
- open 状态用 `--holo-bad` 底色 + `--holo-bad` 边框，closed 用 `--holo-ok`
- 若有 `cooldownUntil`，显示剩余冷却秒数（前端按当前时间计算）

### 5.4 `EndpointHealthRows`（音源 / 端点健康）

每行：scope · endpointId + **行内成功率条** + 延迟徽章 + 最后错误摘要。

## 6. 数据流

```
/api/admin/system  ──►  SystemData.health
                         ├── dimensions[]  ─► HealthDistributionBars
                         ├── trend7d[]     ─┐
                         ├── trend30d[]    ─┴─► HealthTrendChart（内部切换）
                         ├── circuits[]    ─► CircuitBadges
                         └── endpoints[]   ─► EndpointHealthRows
```

**后端零改动**：现有 `/api/admin/system` 已返回全部所需字段。
`healthDimensions` 的 `p95` 字段已存在（`src/lib/healthEvents.ts:44`）。

## 7. 实现顺序（TDD）

每个组件遵循「先写视觉契约测试 → 确认失败 → 实现 → 确认通过」：

1. **Task 1 — 语义色 token**：新增 token + 补齐暗色 `-600` 档；
   测试锁定「两主题下三色均 ≥4.5:1」与「token 存在」。
2. **Task 2 — `HealthDistributionBars`**：测试锁定堆叠条比例、语义色分级、title 明细。
3. **Task 3 — `HealthTrendChart`**：测试锁定柱高=成功率、7/30 切换、空态。
4. **Task 4 — `CircuitBadges` / `EndpointHealthRows`**：测试锁定徽章状态映射、行内条。
5. **Task 6 — 接入面板**：替换四个文本区块，保留全部现有文案与 testid。
6. **Task 7 — 浏览器验收**：真实 3001 容器，明暗两主题截图 + 无控制台异常。

## 8. 验收标准

| 项 | 标准 |
|---|---|
| 视觉契约测试 | 新增测试全绿；全量 `npm test` 零失败 |
| 类型 / lint | `tsc --noEmit` + ESLint 通过 |
| 明暗主题 | 两主题下语义色对比度均 ≥4.5:1（脚本实测） |
| 浏览器 | `/admin/system` 无 JS 异常、无失败请求；两主题截图核对 |
| 回归 | 已有 `probe-admin-panels.mjs` 仍全绿（区块标题 testid 不变） |
| 依赖 | `package.json` 的 dependencies **零新增** |

## 9. 不做的事（YAGNI）

- 不引入图表库；
- 不做趋势图的缩放/框选/多序列对比（P95 折线叠加）——成功率为主已能表达异常；
- 不做端点下钻详情页；
- 不改后端 API 与数据库结构；
- 不做数据自动刷新轮询（当前是进入页面加载一次，保持一致）。

---

## 10. 实施结果（2026-12-10）

### 已实现

- `src/components/admin/HealthVisuals.tsx`：四个纯展示组件
  （`HealthDistributionBars` / `HealthTrendChart` / `CircuitBadges` / `EndpointHealthRows`），
  零图表库，用 flex + 百分比高度手绘。
- `src/app/globals.css`：新增 `--holo-ok` / `--holo-warn` / `--holo-bad` 及 `-soft` 变体；
  亮色取 -700 档、暗色取 -400 档，两主题均 ≥4.5:1。
  同时补齐存量 `text-emerald-600` / `text-amber-600` / `text-rose-600` 的暗色映射。
- `src/app/admin/system/page.tsx`：四个文本区块替换为组件，保留全部原标题文案；
  顶部卡片状态色改走语义 token。
- 页面类型改为复用组件导出的接口，消除重复定义。

### 过程中发现并修复的两个缺陷

1. **空态容器消失**：初版 `CircuitBadges` 在无熔断时直接 `return` 空态文案，
   导致 `data-testid` 容器不存在 —— 探针在「无活动熔断」的生产环境下误判为缺失。
   已统一改为「容器恒渲染，空态在容器内」，并加不变式测试守护。
2. **存量语义色对比度**：见 §4。这不是新组件的问题，而是原面板硬编码的
   `text-*-600` 在两个主题下各有不合格项；补齐暗色映射后存量用法一并受益。

### 验收数据

| 验证 | 结果 |
|---|---|
| `healthSemantics.test.mjs`（新增，WCAG 对比度实测） | 5/5 通过 |
| `healthVisuals.test.mjs`（新增，组件契约 + 空态容器不变式） | 9/9 通过 |
| 全量 `npm test`（53 个注册测试） | 零失败 |
| `tsc --noEmit` + ESLint | 通过 |
| `probe-admin-panels.mjs`（扩展至 19 项） | 19/19 通过 |
| 浏览器实测对比度 | 亮色 5.30–6.29:1、暗色 6.06–8.99:1，全部 AA |
| 比例映射实测 | 0% → 分段 `[0, 100]`；100% → `[100]`；50% 成功率 → 柱高 `50%` |
| 明暗主题 | 两主题下可视化均正常渲染，无 JS 异常、无失败请求 |
| 依赖 | `package.json` 的 `dependencies` **零新增** |

### 未做（留待后续）

- 趋势图未叠加 P95 折线（按 §9 的 YAGNI 决策）；
- 无自动刷新轮询；
- 未做端点下钻。

