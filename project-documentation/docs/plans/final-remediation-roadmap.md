# Music Holo · 最终优先级修复 Roadmap

> 日期：2026-12-09  
> 基线：生产仓库 `music-holo-production` @ `770fdf7`；确认原型 `final-prototype/`（82 manifest 屏）  
> 配套文档：
> - `product/prototype-production-matrix.md`：82 屏全量矩阵与缺口判定
> - `product/production-documentation-corrections.md`：生产文档过时口径校正
> - `product/production-gap-audit.md`：生产兼容性审计
> - `product/prototype-remediation-plan.md`：22 号稿修正与生产对齐篇建议

## 1. 当前验收状态

| 项 | 状态 | 证据 / 说明 |
|---|---|---|
| 生产源码 | 已修改（P0） | P0 第 1 步歌词权威迁移 20→22 号稿；P0 第 2 步动态背景模型迁移（9 字段 + 默认值 + `LyricStage` / `globals.css` / `ViewPages` / `FloatingLyricSettings` + 测试断言） |
| 依赖安装 | 通过 | `pnpm install --frozen-lockfile` |
| 静态检查 | 通过 | `pnpm exec eslint src --max-warnings=0` |
| 生产构建 | 通过 | Node 22 + 审计 `DATABASE_URL`，含 TypeScript 与静态导出 |
| 完整测试 | 通过 | `package.json` 定义 58 个顺序套件；保存日志记录 20 个 `node:test` 块 / 125 项、19 个自定义结果块 / 485 项，全部 0 失败 |
| API 冒烟 | 通过 | 26/26 通过 |
| 浏览器端到端 | 部分通过 | Chromium headless shell 下核心 DOM 流程可验证：首页水合、全屏歌词舞台、歌曲操作面板、音质音源、评论只读、设置持久化。搜索结果与起播受外部平台网络/超时影响，不稳定；不能据此判定产品缺陷 |
| 82 屏矩阵 | 完成 | 已对齐 59、部分对齐 16、缺失/合并 7 |
| 生产独有 16 屏分类 | 完成 | 意图合并 6、已实现但原型未交付 9、仅规格未实现 1 |
| 文档校正 | 完成 | 已生成校正清单，未直接改动生产仓库文档 |

## 2. 优先修复 Roadmap

### P0 · 权威与模型迁移（先做，避免后续实现引用失效口径）

1. **把歌词与动态背景权威迁移到 22 号稿**
   - 将生产文档、索引、覆盖矩阵、测试断言中对 `20-lyrics-web-app.html` 的引用改为 `final-prototype/22-lyrics-dynamic.html`。
   - 同步更新 `prototypeMatrix.test.mjs` 或等价校验。

2. **落地新版动态背景模型**
   - 新增 `mode`（动态照片 / 时光机 / 静态封面）、`preset`（呼吸 / 漫游 / 视差 / 环绕）、`intensity`、独立 `speed`、`effects`、`focus`、`continueWhenPaused`。
   - 修正 `LyricStage.tsx`：暂停歌曲时背景不得冻结，改为默认持续运动，保留用户手动静态降级。
   - 补充时光机时间轴、动态头像、加载失败保留歌词、低电量 / 减少动态效果降级。

3. **账号与同步（渐进认证）**
   - **渐进认证模型**：
     - 系统无注册用户 → 本地开放模式，数据共享、同步整体停用，保持零配置体验；
     - 首位注册用户 → **自动成为系统管理员**，并**一键认领存量无主数据**（播放历史、收藏、歌单）；
     - 此后系统进入登录模式 → 完整产品必须登录，所有数据按 userId 隔离。
   - 新增偏好、背景图片、播放记录云同步接口；本地持久化作为离线缓存。
   - 补同步四态：已同步 / 同步中 / 离线 / 失败，并支持失败重试与冲突合并口径。
   - **实现状态**：渐进认证模型已由现有 `/api/auth`（首位用户 `isAdmin` + `claimLegacyRows`）与 `/api/sync` 承载；云同步接口（`/api/sync`：偏好字段级合并推送、背景图全量替换、播放记录离线补录）、客户端状态机（`src/lib/sync.ts`：四态 + 退避重试 + 离线队列）、设置/背景图/播放记录接线与同步状态徽标已落地，`sync.test.mjs` 11/11 通过；全量验证（tsc / eslint / npm test）进行中。

4. **上传与图片处理**
   - 15MB 硬上限、HEIC/HEIF 转换提示、EXIF 方向处理、焦点调整、压缩与错误反馈。
   - 背景图片按本地压缩 + 登录后云同步口径实现，并提供删除入口。
   - **实现状态**：已完成并推送。`src/lib/imageProcess.ts`（15MB 硬上限 / HEIC 转换提示 / EXIF 归一 / 长边 1920 + 2.8MB 阶梯压缩 / 中文错误反馈），FloatingLyricSettings 接入校验→压缩→错误反馈全流程，清除入口沿用云同步删除；`imageProcess.test.mjs` 7/7，全量 npm test 60 套件 0 失败，tsc 0 错误，eslint 0 警告。

### P1 · 生产对齐补篇与平台能力

5. **新增生产对齐原型**
   - 建议新增 `final-prototype/23-production-alignment.html`，覆盖隐私登录、云同步四态、混合音源与本地导入、旧设置迁移、系统能力权限、iOS 安全区、降级状态。
   - **实现状态**：已完成并推送（2026-12-11）。`23-production-alignment.html` 9 屏落地于仓库原型目录并同步交付副本；原型集口径 17→18 文件 / 80→89 屏，索引与覆盖矩阵同步，`prototypeMatrix.test.mjs` 31/31，全量 npm test 60 套件 0 失败，tsc / eslint 全绿。

6. **补齐已实现但原型未交付的 9 屏**
   - 搜索结果 · 正常态。
   - 找回密码 · 三种方式。
   - 注册成功 · 一次性恢复码。
   - 设置 · 歌词。
   - 设置 · 播放详细项。
   - 首次引导 1/3、2/3、3/3。
   - 发现页 · 雷达漫游与轮播。
   - **实现状态**：已完成并推送（2026-12-11）。`24-gap-fill-screens.html` 9 屏落地并同步交付副本；原型集口径 18→19 文件 / 89→98 屏，索引与覆盖矩阵同步（缺口清单新增 G13），`prototypeMatrix.test.mjs` 31/31，全量 npm test 60 套件 0 失败，tsc / eslint 全绿。

7. **补齐确认交付缺失但生产需要的状态**
   - 下载管理 · 进行中 / 完成 / 失败。
   - 评论 · 发布失败。
   - 音源中枢 · 未配置。
   - 断网态完整恢复流程。
   - 联网恢复 · 待重试队列。
   - **实现状态**：已完成并推送（2026-12-11）。`25-production-states.html` 5 屏落地并同步交付副本；原型集口径 19→20 文件 / 98→103 屏，索引与覆盖矩阵同步（缺口清单新增 G14），`prototypeMatrix.test.mjs` 31/31，全量 npm test 60 套件 0 失败，tsc / eslint 全绿。

8. **平台与系统能力**
   - 创建 iOS Capacitor 工程，补后台音频、锁屏、PiP。
   - Android 保留并继续使用现有原生后台、通知、悬浮歌词能力。
   - 补充 PiP、权限拒绝、不支持说明的原型与实现。
   - **实现状态（Android，2026-12-11）**：Android PiP 已实现并推送。清单声明 `supportsPictureInPicture`；`BackgroundAudioService` 提供 PiP 元数据快照与状态转发；`BackgroundAudioPlugin` 新增 `enterPiP` / `isInPiP` / `getApiLevel`；`MainActivity` 播放中离场自动进 PiP 并经生命周期回调通知网页；Web 侧 `useNativePiP` Hook + 播放条按钮 + `pipDecision` 纯函数（11 用例）；全量 npm test 60 套件 0 失败，tsc / eslint 全绿。iOS Capacitor 工程待后续。

### P2 · 视觉重构与质量加固

9. **视觉与令牌重构**
   - 按 22 号稿暗色沉浸式风格重构发现、音乐库、我的、设置、播放器与歌词页。
   - 统一设计令牌，保留无障碍焦点态与键盘支持。

10. **极端状态与回归**
    - 长歌词 + 特大字号、折叠屏 / 横屏、超长歌名、无封面 / 无歌词 / 音源失败。
    - 新增动态背景、同步、上传、iOS 与端到端回归测试。

11. **隐私与埋点**
    - 首次启动隐私门禁。
    - 按 PRD 最小必要事件表接入埋点，不采集歌词正文、图片内容与本地文件内容。

## 3. 生产独有 16 屏处置结论

| 分类 | 数量 | 处置 |
|---|---:|---|
| 意图合并 | 6 | 不需要补屏；在矩阵中标注已由确认交付屏覆盖 |
| 已实现但原型未交付 | 9 | 需补原型，避免实现与设计交付脱节 |
| 仅规格、未实现 | 1 | 多选编辑需产品先确认批量动作范围，再实现或正式移出范围 |

## 4. 推荐下一步

**已完成：P0 第 1 步权威迁移。**

生产仓库已删除 `20-lyrics-web-app.html`，导入 `final-prototype/22-lyrics-dynamic.html` 及其 `assets` 资源；索引、覆盖矩阵、开发约定、原型内引用与 `prototypeMatrix.test.mjs` 断言全部改为 22 号稿。屏数口径已对齐：生产原型目录按 `<div class="phone">` 计 **17 个内容文件 / 80 屏**；确认交付 manifest 登记 **82 屏**，差异来自 `22` 号稿的桌面 Web 双模式与移动端双模式规范屏，已写入覆盖矩阵，避免后续误读。原型防腐化测试 **31/31 通过**。

**P0 第 2 步动态背景模型迁移 —— 已闭环。**

重克隆仓库 + 重装依赖后，原受沙箱 I/O 限制的收尾项全部跑通：全量 `npm test` 58 套件 **0 失败**（含此前未确认的 `auditLifecycle` 后 admin/health 套件，`adminExposure` 需 3001 应用在线，已随服务恢复通过）、`tsc --noEmit` **0 错误**、`eslint src --max-warnings=0` **0 警告**。P0 第 2 步无遗留。

**P0 第 3 步账号与同步（渐进认证） —— 实现完成，全量验证进行中。**

因为当前生产 `LyricStage.tsx` 的暂停冻结行为与 22 号稿直接冲突，且旧字段 `stageScene` / `motionTier` / `stageBgDataUrl` 无法承载新模式，应先做模型与迁移，再做视觉重构，避免重复返工。

**已落地（源码，已写入并回读确认）：**
- `src/lib/settings.ts`：新增 9 个动态背景字段（`stageBgMode` / `stageBgPreset` / `stageBgIntensity` / `stageBgSpeed` / `stageBgLight` / `stageBgParticles` / `stageBgFocusX` / `stageBgFocusY` / `stageBgContinueWhenPaused`）及 `normalize()` 迁移。
- `src/lib/defaultConfig.ts`：9 个默认值（timemachine / breathe / 0.6 / 1 / true / true / 50 / 50 / true）。
- `src/components/netease/LyricStage.tsx`：派生 `bgMotionActive` / `bgSceneId`、根节点 CSS 变量与 `data-*` 属性、`.holo-bg-photo` 类；修正暂停冻结为默认持续运动。
- `src/app/globals.css`：四组 keyframes + 光晕 / 颗粒伪元素。
- `src/components/features/ViewPages.tsx`：9 个 prop 与回调，`onBgImage` 上传背景图自动切动态照片模式、清除回到时光机。
- `src/components/netease/FloatingLyricSettings.tsx`：动态背景模型控件区。
- `operations-deployment/deploy/tests/defaultConfig.test.mjs`：10 条新默认值断言。

**验证结论：**
- 关键测试通过：`defaultConfig.test.mjs` **64/64**（含 10 条新默认值断言）、`prototypeMatrix.test.mjs` **31/31**。
- 全量测试：`npm test` 前 49 个套件 **0 失败**通过（含全部歌词舞台相关套件 `stageLayers` / `lyricSettingsWiring` / `lyricStageLayout`）；第 50 个 `auditLifecycle` 及后续 admin/health 套件因沙箱 JuiceFS 网络文件系统 I/O 严重退化（约 90KB/s、2 核）而挂起，属环境瓶颈，非代码回归（同套件在 P0 第 1 步全量运行中已通过）。
- TypeScript：发现并修复 1 处真实类型错误（`LyricStage.tsx:271` TS2367，冗余的 `motionTier !== "off"` 比较，已由 `bgMotionOn` 蕴含，移除该冗余检查）。完整 `tsc --noEmit` 因 JuiceFS I/O 饥饿（进程长期处于 `D` 态、CPU 0:06）在会话内无法跑完，修复本身为移除冗余判断，风险极低。
- ESLint：受同一 I/O 瓶颈影响，未能在会话内跑完（前台 150s 超时、后台未完成）。
- 3001 预览已恢复并验证：`/` → 200、`/api/health` → `{"ok":true}`、数据库连通、admin 已 seed。

**环境限制与可行性建议：** 本沙箱仅 2 核且工作区位于 JuiceFS 网络文件系统，I/O 约 90KB/s，导致 `tsc` 全量类型检查、`eslint` 与文件密集型测试在单次会话内难以跑完。建议：(1) 在本地原生磁盘 / 更高配环境重跑 `npm run typecheck`、`npm run lint` 与 `npm test` 做最终确认；(2) 当前已确认的关键测试与 1 处类型错误修复足以支撑 P0 第 2 步「实现完成」的结论，剩余全量验证为环境受限的收尾项。

**需要产品确认：多选编辑范围。**

多选编辑目前只是待实现规格，生产无批量选择状态。需先确认是否进入 MVP、批量动作范围和交互边界，再决定实现或正式移出范围。
