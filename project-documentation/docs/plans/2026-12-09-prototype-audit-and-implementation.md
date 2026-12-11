# 高真原型核查与实现落地计划

日期：2026-12-09
范围：`design-reference/design/prototype/`（20 个文件 / 96 屏）+ 对应实现代码
前置：[2026-12-06-prototype-coverage-matrix.md](2026-12-06-prototype-coverage-matrix.md)（已修订）、[22-lyrics-dynamic.html](file:///C:/Users/Ocelo/Desktop/Demo/music-aggregator-system-architecture/design-reference/design/prototype/22-lyrics-dynamic.html)（歌词实现基准）

---

## 阶段 0 · 全量原型核查（已完成）

### 0.1 核查方法

对 20 个原型文件逐个提取「页面/组件断言」，再到实现侧定位对应模块，比对三件事：

1. **原型声称的入口，代码里是否可达**（有组件 ≠ 有入口）
2. **原型声称的状态，代码里是否有对应分支**（成功态 ≠ 失败态）
3. **原型文案与代码文案是否一致**（避免照着原型写出了第二套口径）

### 0.2 核查结论

| # | 结论 | 证据 | 处理 |
|---|---|---|---|
| A1 | **多选编辑未实现** | 全仓无 `selected`/批量选择状态；`SwipeRow` 的长按回调是打开「更多」面板（`TrackList.tsx:101`），不是进入多选模式 | 原型降级为「待实现规格」，覆盖矩阵改状态 |
| A2 | **首次启动引导三步未实现** | 全仓无 onboarding/guide 状态；`PwaPrompts.tsx` 只有安装引导、���新提示、断网提示三类浮条 | 原型降级为「待实现规格」 |
| A3 | **本地音乐独立页无入口** | `LocalPlayerApp.tsx` 存在，但 `src/app/` 下无任何路由引用（全仓仅该文件自身出现） | 阶段 3 接入 |
| A4 | **歌曲百科仅为第三方参考稿能力** | 只出现在 `13-netease-faithful.html`；当前无数据源 | 明确「不做」，从矩阵移出 |
| A5 | **评论失败态缺重试按钮** | `CommentsPanel.tsx:141` 仅渲染错误文案，无恢复动作；规格要求「重新加载」 | 阶段 2 补 |
| A6 | **评论加载态为转圈而非骨架** | `CommentsPanel.tsx:136-140` 是 `Loader2` 转圈；规格要求骨架屏 | 阶段 2 补 |
| A7 | **专辑曲目失败仅 toast，无内联错误** | `useCatalog.ts:147-149` 失败后清空列表并 `notify`，页面看不到原因也无法就地重试 | 阶段 2 补 |
| A8 | **公共歌单详情失败态缺重试** | `PlaylistSquare.tsx:462-465` 只渲染错误文字 | 阶段 2 补 |
| A9 | **歌词区缺无障碍语义** | `LyricStage.tsx` 歌词容器无 `role="region"`/`aria-label`；歌词行不可聚焦、无法键盘激活 | 阶段 1 补 |
| A10 | **海报文案与新规格矛盾** | `LyricPosterModal.tsx:479` 写「可直接分享到社交平台」，规格为「下载后由系统或用户分享」 | 阶段 1 改文案 |
| A11 | **三布局已实现但无测试锁定** | `LyricStage.tsx:267-306` 已有 `layeredNav`/`lyricDetailOpen`/`lg:grid-cols` 三套结构，但无回归测试 | 阶段 1 补测试 |

### 0.3 核查通过（无需改动）的部分

- 搜索 / 榜单 / 歌手 / 风格 / 歌单广场：均有 loading / error / 空态与重试按钮（`ArtistSquare.tsx:129`、`StyleSquare.tsx:148`、`PlaylistSquare.tsx:162`）。
- 搜索建议与热门搜索：`NeteaseHeader.tsx:98` 已实现，含历史与热门两组。
- 下拉刷新：`usePullToRefresh` + `PullRefreshIndicator` 已实现。
- 队列拖拽排序：`StageQueueSheet` / `QueueDrawer` 的 `onReorder` 已实现。
- Toast 三语义：`useToast` 已实现。
- 试听台、诊断面板、歌单导入失败、脚本测试失败：均有对应错误分支。

---

## 阶段 1 · 歌词主线落地（对应建议 1）

| 任务 | 步骤 | 文件 | 验收 |
|---|---|---|---|
| T1.1 | 歌词容器补 `role="region"` + `aria-label`，歌词行补 `tabIndex`/`role="button"`/`aria-current` + Enter/Space 激活 seek | `src/components/netease/LyricStage.tsx` | 键盘可逐句定位；焦点环可见 |
| T1.2 | 海报导出文案对齐规格 | `src/components/netease/LyricPosterModal.tsx` | 不再承诺「直接分享到社交平台」 |
| T1.3 | 歌词四态 + 三布局 + 设置归属写进回归测试 | 新增 `operations-deployment/deploy/tests/lyricStageLayout.test.mjs` | 变异验证：改动即红 |
| T1.4 | 测试接入 `package.json` test 脚本 | `package.json` | `pnpm test` 含新套件 |

---

## 阶段 2 · 运行态失败分支落地（对应建议 2）

| 任务 | 步骤 | 文件 | 验收 |
|---|---|---|---|
| T2.1 | 评论加载态改骨架屏 | `src/components/netease/CommentsPanel.tsx` | 与 8 号稿一致 |
| T2.2 | 评论失败态加「重新加载」按钮 | 同上 | 点击后重新请求，不重载页面 |
| T2.3 | 专辑曲目失败给内联错误 + 重试 | `src/hooks/useCatalog.ts`、`src/app/page.tsx` | 不再只靠 toast；错误在页面上可见 |
| T2.4 | 公共歌单详情失败态加「重试」 | `src/components/netease/PlaylistSquare.tsx` | 与 5 号稿一致 |
| T2.5 | 补失败态回归测试 | 新增 `operations-deployment/deploy/tests/runtimeErrorStates.test.mjs` | 关键分支有断言 |

---

## 阶段 3 · 待接入清单处理（对应建议 3）

| 任务 | 步骤 | 文件 | 验收 |
|---|---|---|---|
| T3.1 | 本地音乐接入：新增独立路由 + 库内入口 | `src/app/local-music/page.tsx`（新建）、`src/app/page.tsx`、Android 壳 | 入口可达；权限态可操作 |
| T3.2 | 本地音乐入口在原型与矩阵同步改「已接入」 | `10-finals-all.html`、`6-me-all.html`、覆盖矩阵 | 状态一致 |
| T3.3 | 多选编辑：原型标为待实现规格，矩阵改状态 | `10-finals-all.html`、覆盖矩阵 | 不再声称已实现 |
| T3.4 | 首次引导三步：原型标为待实现规格，矩阵改状态 | `8-misc-all.html`、覆盖矩阵 | 不再声称已实现 |
| T3.5 | 歌曲百科：明确「本期不做（缺数据源）」 | 覆盖矩阵 | 从缺口表移入决策记录 |

---

## 阶段 4 · 验证与归档

| 任务 | 步骤 | 验收 |
|---|---|---|
| T4.1 | 全量测试 | `pnpm test` 全绿 |
| T4.2 | Lint | `pnpm exec eslint <改动文件>` exit 0 |
| T4.3 | 类型检查 | 本次改动文件零错误；其余错误需注明来源 |
| T4.4 | 原型结构校验 | 20 文件标签平衡、屏数与索引一致、无乱码 |
| T4.5 | 覆盖矩阵补第九节「原型 ↔ 实现核查结果」 | 记录 A1–A11 的最终处置 |

---

## 范围边界

1. **不触碰**工作区中其他线程的未提交改动（`src/app/admin/`、`src/app/api/auth/`、Dockerfile、部署脚本等）。
2. **不重做**已定稿视觉；只补状态、语义与缺失入口。
3. 阶段 3 的「多选编辑」「首次引导」只做**规格标注与排期**，不在本轮实现完整功能（工作量独立于本轮，且需产品决策）。
4. 歌曲百科缺数据源，本轮不实现，只在矩阵中留决策记录。

---

## 执行结果（2026-12-09 完成）

### 阶段 1 · 歌词主线

| 任务 | 状态 | 落地 |
|---|---|---|
| T1.1 歌词区无障碍语义 | ✅ | 容器 `role="region"` + `aria-label`；歌词行 `tabIndex`/`role="button"`/`aria-current` + Enter/Space 激活 seek + `focus-visible` 焦点环 |
| T1.2 海报文案对齐规格 | ✅ | 「可直接分享到社交平台」→「1080 × 1440 PNG · 本地生成；分享由下载后系统或用户完成」 |
| T1.3 三布局与四态测试 | ✅ | `lyricStageLayout.test.mjs`（20 项），已做变异验证（改坏即红） |
| T1.4 测试接入 test 脚本 | ✅ | `package.json` |

### 阶段 2 · 运行态失败分支

| 任务 | 状态 | 落地 |
|---|---|---|
| T2.1 评论加载骨架屏 | ✅ | 转圈 → 骨架（`animate-pulse` 三行占位） |
| T2.2 评论失败可重试 | ✅ | 「重新加载」按钮；nonce 重取（不重载页面）；并发响应有请求序号保护 |
| T2.3 专辑曲目失败内联错误 | ✅ | `useCatalog` 新增 `albumError` + `retryAlbum`；页面渲染 `role="alert"` 错误块 + 「重试」；空列表不再误显为「无内容」 |
| T2.4 公共歌单详情失败重试 | ✅ | nonce 重取 + 「重试」按钮 |
| T2.5 失败态回归测试 | ✅ | `runtimeErrorStates.test.mjs`（25 项） |

> 实施中由 lint 发现并修正了一处真实问题：评论重试最初把 `setError(null)` 放在 effect 体内同步执行，
> 触发 `react-hooks/set-state-in-effect`。改为「事件处理器重置 + 渲染期派生 `visibleError`/`loading`」后消除。

### 阶段 3 · 待接入清单

| 任务 | 状态 | 落地 |
|---|---|---|
| T3.1 本地音乐接入 | ✅ | 新增 `src/app/local-music/page.tsx` 独立路由；「我的」页加入口卡片（说明权限与离线边界） |
| T3.2 原型/矩阵同步 | ✅ | 6/10 号稿与矩阵改「已接入」 |
| T3.3 多选编辑标注 | ✅ | 10 号稿改「待实现规格」并写明需产品确认批量动作范围 |
| T3.4 首次引导标注 | ✅ | 8 号稿改「待实现规格」，文案按当前能力校正 |
| T3.5 歌曲百科决策 | ✅ | 矩阵记为「本期不做（缺数据源）」 |

### 阶段 4 · 验证结果

| 检查 | 结果 |
|---|---|
| `pnpm test`（54 个子套件） | ✅ exit 0；逐个执行 54/54 通过 |
| 新增 3 个套件稳定性 | ✅ 连续 3 轮 0 失败 |
| ESLint（13 个改动文件） | ✅ exit 0 |
| TypeScript | ✅ **0 错误**（此前 `.next` 生成类型的报错已随重新生成消失） |
| 原型结构 | ✅ 20 文件 div/section/table 全平衡，96 屏与索引一致 |
| 编码 | ✅ 全仓 mojibake = 0 |

> 注：一次 `pnpm test` 曾以 `DATABASE_URL is required` 失败，复查确认为并行工作线
> （`src/app/admin/` 与账号找回测试正在被改动）造成的瞬时干扰；逐个执行 54 个子套件与
> 连续两次 `pnpm test` 均通过，与本次改动无关。

