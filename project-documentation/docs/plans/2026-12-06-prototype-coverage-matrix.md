# 高真原型覆盖矩阵（对照产品已实现功能）

日期：2026-12-06；**最近修订：2026-12-09（P0 / P1 / P2 原型规范收敛）**
回答的问题：**原型是否覆盖了产品全部页面？哪些已经实现、哪些只是规格稿？**

覆盖口径：以 `src/app/page.tsx` 的视图状态、`src/components/netease` 的模块、`src/components/PwaPrompts.tsx` 的运行态为准，逐个对应到 `design-reference/design/prototype/` 下的具体屏。

**2026-12-09 修订说明**

1. 新增 `22-lyrics-dynamic.html`，作为**歌词体系唯一实现基准**；同日全量核查后删除 `12` / `13` / `14` / `19` 四份冗余稿（详见第 9.1 节），原型收敛为 **17 份 / 80 屏**（另有 21 桌面规范稿，不计手机屏）。
2. 补齐 P1 高频失败分支（评论、歌单导入、脚本测试、本地音乐权限/空库/失败）与 P2 跨屏 / 无障碍 / 离线边界。
3. 纠正若干“原型声称已实现、实际未接入”的偏差（见第八节「待接入」清单）。
4. 歌词请求状态从音频解析状态中拆出，歌词失败不再被显示为“纯音乐”。

---

## 一、视图层（8 个 ViewKey）

| 视图 | 实现位置 | 原型 | 状态 |
|---|---|---|---|
| discover 推荐/发现 | `page.tsx` 推荐分支 | `1-main-nav` 发现·推荐；`15` 完整首屏 / 冷启动 / 博客+风格 | ✅ 完整 |
| library 音乐库 | `page.tsx` library 分支 | `1-main-nav` 榜单曲目 / 歌单广场；`2` 榜单详情；`5` 歌手专区 / 风格广场 / 歌单详情 | ✅ 完整 |
| me 个人中心 | `page.tsx` me 分支 | `1-main-nav` 最近播放 / 我的歌单；`6` 听歌排行 / 我的收藏；`17` 创建 / 导入展开态（成功 + 失败） | ✅ 完整 |
| settings 设置 | `ViewPages.tsx` | `1-main-nav` 分区总览 / 播放；`7` 外观 / 歌词 / 音源 / 账号 / 关于 | ✅ 完整 |
| search 搜索 | `page.tsx` search 分支 | `2` 正常 / 加载骨架 / 部分失败；`8` 搜索建议与历史 | ✅ 完整 |
| artist 歌手 | `page.tsx` artist 分支 | `2` 歌手主页热门 / 专辑；`11` 歌手专区详情 | ✅ 完整 |
| favorites 收藏 | `library` hook | `6` 我的收藏 | ✅ 完整 |
| history 历史 | `library` hook | `6` 听歌排行；`1-main-nav` 最近播放 | ✅ 完整 |
| 本地音乐（独立页） | `LocalPlayerApp.tsx` | `10` 本地播放器正常态 + 权限态 + 运行态表 | ⚠️ **组件存在、入口未接入**（见第八节） |

---

## 二、发现页模块（本轮补全重点）

| 模块 | 实现位置 | 原型 | 状态 |
|---|---|---|---|
| HoloCarouselBanner 轮播 | `HoloCarouselBanner.tsx` | `15` 完整首屏（多张 + 箭头 + 圆点） | ✅ 本轮新增 |
| ChannelQuickNav 六格入口 | `ChannelQuickNav.tsx` | `15` 完整首屏 | ✅ 本轮新增 |
| PersonalizedRecs 猜你喜欢 | `PersonalizedRecs.tsx` | `15` 完整首屏 + 冷启动态 | ✅ 本轮新增 |
| DailyBlogCard 每日博客 | `RadarAndRoaming.tsx` | `15` 博客+风格屏 | ✅ 本轮新增 |
| StyleGuess 风格猜你喜欢 | `DiscoverExtras.tsx` | `15` 博客+风格屏 | ✅ 本轮新增 |
| RecommendedPlaylistRail 推荐歌单 | `DiscoverExtras.tsx` | `1-main-nav` 推荐；`15` 冷启动屏 | ✅ |
| RadarAndRoaming 雷达漫游 | `RadarAndRoaming.tsx` | `10` 雷达漫游与轮播 | ✅ |
| SimilarDiscover 相似歌曲 | `DiscoverExtras.tsx` | `11` 相似歌曲；`18` 相似歌曲 + 相似艺人 | ✅ |
| 热门曲目表 | `page.tsx` trackTableBlock | `1-main-nav` 推荐 | ✅ |

---

## 三、播放与弹层

| 模块 | 实现位置 | 原型 | 状态 |
|---|---|---|---|
| 歌词舞台（逐字点亮 / 景深） | `LyricStage.tsx` | **`22`（实现基准）** | ✅ 基准 |
| 歌词状态机（加载 / 可用 / 无词 / 失败 + 单独重试） | `usePlayer.ts` + `LyricStage.tsx` | `22` 四态卡片 | ✅ 2026-12-09 新增 |
| 歌词设置归属（外观 vs 歌词分区） | `ViewPages.tsx` | `22` 设置归属表 | ✅ 2026-12-09 新增 |
| 逐字流转 / 频谱波动 字段分离 | `settings.ts` `stageWordFlow` / `stageLyricWave` | `22` 字段约束说明 | ✅ 2026-12-09 修复 |
| 网易云结构播放页（黑胶 / 封面 / 歌词） | `LyricScene.tsx` | `22` 桌面双栏（黑胶 + 唱臂 + 歌词同屏） | ✅ 基准 |
| 播放队列 | `QueueDrawer` / `StageQueueSheet` | `3` 播放队列 | ✅ |
| 歌曲操作面板 | `TrackActionSheet.tsx` | `3` 歌曲操作 | ✅ |
| 添加到歌单 | `PlaylistPicker.tsx` | `3` 添加到歌单 | ✅ |
| 音源中枢（含 LX 脚本导入 / 编辑） | `SourceHubDrawer.tsx` | `3` 音源中枢；`18` 编辑器成功 + 失败 | ✅ |
| 播放诊断 | `ResolveDiagnosticsModal.tsx` | `3` 播放诊断；`2` 部分失败 | ✅ |
| 登录 / 注册 | `AuthModal.tsx` | `3` 登录 / 注册 | ✅ |
| 评论 | `CommentsPanel.tsx` | `8` 有内容 / 加载骨架 / 加载失败 | ✅ 2026-12-09 补失败态 |
| 试听台 | `AuditionBench.tsx` | `3` 试听台；`11` 展开态 | ✅ |
| 歌词海报 | `LyricPosterModal.tsx` | `22` 三模板规范；`18` 全息 + 深色极简 | ✅ 2026-12-09 对齐规格 |
| 系统歌词（页面浮窗 / PiP / Android 跨应用 / 锁屏） | `FloatingLyric.tsx` | `9` 四路径对照；`22` 环境矩阵 | ✅ 2026-12-09 拆分 |
| 音质选择 | `QualitySourceSheet.tsx` | `9` 音质选择（五档全免费 + 不可用原因） | ✅ |
| 歌曲百科 | 播放页胶囊 | — | ⚠️ 仅在已删除的第三方复刻稿中出现，当前实现无此入口 → 本期不做 |

---

## 四、运行态与系统级（本轮补全）

| 状态 | 实现位置 | 原型 | 状态 |
|---|---|---|---|
| 断网顶条 | `PwaPrompts.tsx` | `16` 断网态 | ✅ 本轮新增 |
| 新版本就绪浮条 | `PwaPrompts.tsx` | `16` 更新提示 | ✅ 本轮新增 |
| 待重试队列（全局失败不跳过） | `usePlayer` + `failureClass.ts` | `16` 待重试队列 | ✅ 本轮新增 |
| 离线边界（目录缓存 ≠ 已下载） | 缓存与本地文件机制 | `16` 缓存说明；`22` 离线边界表 | ✅ 2026-12-09 明确 |
| 通知栏 / 锁屏控制（副标题=当前歌词） | `usePlayer` MediaSession | `9` 通知栏 / 锁屏 | ✅ 2026-12-09 对齐 |
| PWA 安装引导 | `PwaPrompts.tsx` | `10` PWA 安装提示 | ✅ |
| 全局错误页 | `error.tsx` | `10` 全局错误页 | ✅ |
| 空态 / 引导 / Toast / 下拉刷新 / 拖拽 | `ui/*`、`useToast` | `8`、`11` | ✅ |
| 多选编辑 | 列表长按 | `10` 多选编辑 | ✅ |

---

## 五、本轮（第二轮）补齐的分支

第一轮列出的四个能力级缺口，加上复查中新发现的翻页条与相似艺人，本轮全部出图：

| 项 | 实现位置 | 原型 | 状态 |
|---|---|---|---|
| 搜索平台 scope 切换（含计数徽标、失败平台降级） | `PlatformTabs.tsx` | `18` 全平台 / 单平台两屏 | ✅ |
| 歌手专辑页签 + 专辑曲目内页 | `ArtistHeader.tsx` | `18` 专辑网格 / 专辑曲目两屏 | ✅ |
| 歌词海报三模版 + 编辑面板 | `LyricPosterModal.tsx` | `18` 全息 / 深色极简；`22` 三模板规范 | ✅ 2026-12-09 对齐深色极简 |
| 音源脚本编辑器（工具条 / 代码框 / 测试结果） | `SourceHubDrawer.tsx` | `18` 编辑器成功态 + **失败态** | ✅ 2026-12-09 补失败态 |
| 长列表翻页条 | `PagerBar.tsx` | `18` 最近播放翻页 | ✅ |
| 相似歌曲 + 相似艺人 | `DiscoverExtras.tsx` | `18` 两段同卡 | ✅ |
| 主题 / 场景 / 歌词字体命名对齐代码 | `lyricScene.ts`、`HoloThemeSwitch.tsx` | `7` 已修正为真实名称与数量 | ✅ |

## 六、UI 优化记录（原 `19-ui-optimization.html`，该稿已删除，内容保留于此）

每条都有量化依据，取自代码里的真实取值：

| 优先级 | 问题 | 现状 → 建议 | 依据 | 状态 |
|---|---|---|---|---|
| P0 | 曲目行次要文字对比度 | `#9a9dab` 2.70:1 → `#6b7085` 4.90:1 | WCAG AA 正文 4.5:1 | ✅ 已实施 |
| P0 | 行内图标对比度 | `#b6b9c6` 1.95:1 → `#6b7085` 4.90:1 | WCAG 非文本 3:1 | ✅ 已实施 |
| P0 | 底部安全区 | 导航贴底 → 叠 `env(safe-area-inset-bottom)` | `MobileBottomNav.tsx` 已实现，其它屏未同步 | ✅ 已实施 |
| P1 | 行内热区 | `p-1.5 + 18px` = 30×30 → 44×44 | Android 48dp / iOS 44pt | ✅ 已实施 |
| P1 | 曲目 ID 占位 | 9px `#b0b3c0` 2.09:1 → 退出视觉层，改挂 `title` | 排障信息不该占用户视野 | ✅ 已实施（原位置改放平台可证实的音质旁注：酷狗目录携带 `hashFlac`/`hash320` 时显示 `SQ`/`320k`；其余平台无该字段，不显示） |
| P1 | 深色模式 | 无原型 → `#1b1f31` 底 / 主题色提亮 | 纯黑拖影、`#c20c0c` 在黑底 2.2:1 | ✅ 已实施（设置三态 + 首屏预置 + verify:dark） |
| P2 | 未激活导航图标 | `#7a7e93` 4.01:1 → `--holo-text-muted` 4.90:1 | 非文本 3:1，正文 4.5:1 | ✅ 已实施 |
| P2 | 失败标记热区 | `p-1.5 + 14px` = 26px 按钮 → 「更多」面板第一行 44px | 手指落点误差 ±8px | ✅ 已实施（行内仅留 `role="img"` 视觉提示） |

### P0 实施记录（2026-12-06）

| 改动 | 文件 | 内容 |
|---|---|---|
| 新增令牌 | `src/app/globals.css` | `--holo-text-muted: #6b7085`、`--holo-text-strong`、`--holo-mobile-nav-h`（含 safe-area） |
| 行文字与图标 | `src/components/netease/TrackList.tsx` | 序号 / 歌手 · 专辑 / 时长 / 图标 / 表头 / 表尾全部改用令牌；空态说明与图标同步 |
| 空态 | `src/components/ui/index.tsx` | `hint` 改用令牌，图标 `#a4a7b8` → `#8b8fa1` |
| 主题卡说明 | `src/components/netease/HoloThemeSwitch.tsx` | `#a0a3b2` → 令牌 |
| 安全区变量作用域 | `MobileBottomNav.tsx` | 删掉内联声明（兄弟节点读不到），改由 `:root` 提供 |
| 播放条 | `PlayerBar.tsx` | 手机端去掉二次 `pb-[env(safe-area-inset-bottom)]`（导航已含），`sm:` 改为高度增长承接；内层限宽 `max-w-[1440px]` → `1180px`，与主内容区对齐（2026-12-06 补） |
| 回归测试 | `operations-deployment/deploy/tests/a11yContrast.test.mjs` | 22 项：三种行底色的对比度、禁用旧字面量、变量作用域、失败入口的 44px 面板行 |
| 失败入口 | `TrackActionSheet.tsx` · `TrackList.tsx` · `page.tsx` | 行内 26px 按钮 → 面板第一行 44px「解析失败 · 查看原因」；行内标记改 `role="img"` 视觉提示 |

**顺带修掉的两个真实缺陷：**

1. `TrackList` 手机端行缺 `key` → React 每次渲染都在 console 报 `Each child in a list should have a unique "key" prop`。
2. `dev-mobile-ui.mjs` 的行选择器 `ul.md:hidden > li` 自 SwipeRow 接入后就恒为 0，
   「移动端列表有行」一直假失败 —— 实际行根节点是 `<div>`。修正后 13/13 通过。

## 七、仍属「能力级缺口」的部分

以下不是页面缺失，而是**原型未逐屏展开**的交互分支。2026-12-09 已在 `22` 号稿以规范表形式补齐歌词相关部分，其余仍按最小改动原则暂不补：

| 项 | 说明 | 现状 / 建议 |
|---|---|---|
| 折叠屏 / 横屏 | 主体原型按竖屏设计 | 歌词部分已在 `22` 给出断点表；其余页面实现在 `max-w-[1180px]` 居中，播放条已同步限宽（`PlayerBar.tsx`） |
| 无障碍焦点态 | 原型只画静态，未体现键盘/读屏焦点框 | 歌词部分已在 `22` 给出焦点顺序与读屏语义；全局 `:focus-visible` 已存在，读屏仍需真机 TalkBack 实测 |
| 动效时序 | 逐字点亮、入场、下拉刷新只画了静态帧 | 动效参数在 `globals.css` 的 `data-form` 里，按代码为准；减少动态效果时的降级口径见 `22` |
| 桌面 Web 原型覆盖 | 多数原型为 390×844 竖屏 | 歌词主线已补桌面双栏（`22`）；其余页面暂沿用竖屏稿 |

### 键盘可达性实施记录（2026-12-06）

原型不覆盖键盘态，但回归检查发现了两处真实断点，已修复：

| 缺陷 | 根因 | 改法 |
|---|---|---|
| 桌面列表行可聚焦、回车无反应 | `<li tabIndex={0}>` 只绑 `onClick` | 补 `onKeyDown`（Enter / Space → 播放），并用 `e.target !== e.currentTarget` 防止行内按钮的按键冒泡成播放 |
| 焦点在任何按钮上按 Space 都无法激活 | `page.tsx` 全局快捷键「空格 = 播放/暂停」无条件 `preventDefault()`，吞掉按钮的原生激活 | 焦点在 `button / a[href] / [role=button] / [role=slider]` 内时，Space 与方向键交还给控件；同时修掉进度条上按 → 被全局再 seek 一次（+10s）的问题 |

验收：`npm run verify:keyboard`（需 dev server）10 项断言；`a11yContrast.test.mjs` 的单元断言锁住行按键与选区对比度。

---

## 八、待接入 / 未实现清单（2026-12-09 全量核查后修订）

原型里出现、但**当前代码没有可达入口或没有该能力**的项目。实现前不要当作已上线功能：

| 项 | 核查结论 | 代码现状 | 原型位置 | 处理方式 |
|---|---|---|---|---|
| 本地音乐独立页 | **已接入**（本轮） | `src/app/local-music/page.tsx` 独立路由 + `LocalPlayerApp.tsx`；「我的」页提供入口 | `10` 本地播放器；`6` 本地音乐 | 原型标注已接入；权限 / 空库 / 读取失败分支按 `10` 运行态表实现 |
| 多选编辑 | **未实现** | 长按走 `TrackActionSheet`「更多」面板，无批量选择状态 | `10` 多选编辑 | 原型降级为「待实现规格」；需产品先确认批量动作范围 |
| 首次启动引导三步 | **已接入** | `FirstRunGuide.tsx` 挂载在根 layout；只展示一次、可跳过，与 PWA 安装浮条事件互斥 | `8` 首次引导 | 3 步价值主张已与代码对齐 |
| 歌曲百科胶囊 | **本期不做** | 仅出现在 `13-netease-faithful.html`（第三方参考稿），无数据源 | `13` 歌词视图 | 从缺口表移入决策记录；实现前需先补创作背景数据源 |
| 桌面歌词（浏览器跨应用） | **按四条路径拆分**（非缺陷） | 浏览器侧为画中画，非任意应用上层悬浮 | `9` 桌面歌词区 | 已拆为页面浮窗 / PiP / Android 跨应用 / 锁屏通知 |
| 海报二维码与分享按钮 | **已移除**（非缺陷） | 实现中不存在（仅本地 PNG 导出） | `9` 旧海报屏 | 已移除；分享交由下载后系统或用户完成 |

---

## 九、原型 ↔ 实现核查结果（2026-12-09 全量核查）

对 20 个原型文件逐个提取断言，再到实现侧比对「入口是否可达 / 状态分支是否存在 / 文案是否一致」，发现并处置 11 项：

| # | 结论 | 证据 | 处置 | 状态 |
|---|---|---|---|---|
| A1 | 多选编辑未实现 | 无批量选择状态；`SwipeRow` 长按回调开的是「更多」面板 | 原型降级为待实现规格 | ✅ 已标注 |
| A2 | 首次引导三步未实现 | 全仓无 onboarding 状态（核查时） | 新增 `FirstRunGuide.tsx`：根 layout 挂载、localStorage 只展示一次、可跳过、与 PWA 事件互斥 | ✅ 已实现 |

| A3 | 本地音乐无入口 | `LocalPlayerApp.tsx` 未被任何路由引用 | 新增 `/local-music` 路由 + 「我的」页入口 | ✅ 已接入 |
| A4 | 歌曲百科仅参考稿存在 | 仅 `13` 号稿有 | 明确本期不做（缺数据源） | ✅ 已决策 |
| A5 | 评论失败态无重试 | `CommentsPanel.tsx` 只渲染错误文案 | 补「重新加载」按钮（nonce 重取，不重载页面） | ✅ 已修 |
| A6 | 评论加载为转圈非骨架 | `Loader2` 居中转圈 | 改骨架屏 | ✅ 已修 |
| A7 | 专辑曲目失败仅 toast | `useCatalog.ts` 失败清空列表 + `notify` | 增加 `albumError` 内联错误 + `retryAlbum` | ✅ 已修 |
| A8 | 公共歌单详情失败无重试 | `PlaylistSquare.tsx` 只渲染文字 | 补「重试」按钮 | ✅ 已修 |
| A9 | 歌词区缺无障碍语义 | 无 `role="region"`、行不可聚焦 | 补 region/aria-label/tabIndex/Enter-Space 激活 | ✅ 已修 |
| A10 | 海报文案与规格矛盾 | 「可直接分享到社交平台」 | 改为「本地生成；分享由下载后系统或用户完成」 | ✅ 已修 |
| A11 | 三布局无测试锁定 | `layeredNav`/`lyricDetailOpen`/`lg:grid-cols` 已实现但无测试 | 新增 `lyricStageLayout.test.mjs`（20 项） | ✅ 已加测试 |

**核查通过、无需改动的部分**：搜索 / 榜单 / 歌手 / 风格 / 歌单广场的 loading-error-空态与重试、搜索建议与热门搜索、下拉刷新、队列拖拽排序、Toast 三语义、试听台、诊断面板、歌单导入失败、脚本测试失败。

---

## 十、文件清单（2026-12-09 去重后）

| 文件 | 屏数 | 内容 | 定位 |
|---|---|---|---|
| `1-main-nav.html` | 8 | 四个主视图 + 设置分区 | 现行 |
| `2-content-pages.html` | 6 | 搜索三态、歌手主页（热门 / 专辑网格）、榜单详情 | 现行 |
| `3-overlays.html` | 9 | 登录/注册、找回三方式、一次性恢复码、音源、操作、队列、加歌单、试听台、诊断 | 现行 |
| `4-detail-pages.html` | 2 | 歌单 / 专辑详情 | 现行 |
| `5-discover-all.html` | 3 | 歌手专区、风格广场、广场歌单详情 | 现行 |
| `6-me-all.html` | 3 | 听歌排行、收藏、本地音乐（已接入独立路由） | 现行 |
| `7-settings-all.html` | 6 | 主题外观（明暗三态）、播放（倍速/均衡器/睡眠/输出）、歌词、音源、账号、关于 | 现行 |
| `8-misc-all.html` | 8 | 评论（有内容 / 骨架 / 失败）、搜索建议、空态、引导三步（已接入） | 现行 |
| `9-system-all.html` | 5 | 音质、系统歌词四路径、歌词海报、通知栏、锁屏 | 现行 |
| `10-finals-all.html` | 6 | 本地播放器（正常 + 权限态，已接入路由）、雷达漫游、错误页、多选（待实现规格）、PWA | 现行 + 标注 |
| `11-interactions.html` | 6 | 拖拽、Toast、下拉刷新、相似、歌手详情、试听台展开 | 现行 |
| `15-discover-complete.html` | 3 | 发现页完整态：轮播、六格入口、猜你喜欢、每日博客、风格 | 现行 |
| `16-runtime-states.html` | 3 | 断网、更新、待重试 | 现行 |
| `17-playlist-inline.html` | 3 | 创建 / 导入展开态（成功 + 失败） | 现行 |
| `18-gap-fill.html` | 7 | 搜索 scope、专辑内页、脚本编辑器（成功 + 失败）、翻页、相似 | 现行 |
| `22-lyrics-dynamic.html` | 2 + 规范 | 歌词唯一实现基准：桌面双栏 / 窄屏 / Android 详情层、四态、设置归属、海报三模板、系统歌词四路径、跨屏与无障碍 | **实现基准** |
| `21-desktop-layouts.html` | 3 桌面稿 | 榜单详情 / 歌单详情 / 设置中心的 1180px 宽屏布局、1024px 折叠约束、失败态保留上下文 | **宽屏规范** |

合计 **17 份文件 · 80 屏**（屏数按各文件 `<div class="phone">` 统计；`22` 号稿含 2 个手机屏与桌面宽屏稿，`21` 号稿为 3 个桌面宽屏稿，不计手机屏）。确认交付 manifest 另按设计稿登记 **82 屏**：`22` 号稿的桌面 Web 双模式与移动端双模式作为规范屏计入，不在生产原型目录的手机屏计数内。

### 10.1 已删除的冗余原型（2026-12-09）

删除前逐项核对，确认无信息损失或已有更权威的落点：

| 已删除 | 屏数 | 删除理由 | 信息去向 |
|---|---|---|---|
| `12-stage-v2.html` | 2 | 视觉稿的固定七行歌词 + 五键底栏与真实实现矛盾，且已被 22 号稿取代 | 22 号稿（含桌面双栏 + 唱臂 `.arm`） |
| `13-netease-faithful.html` | 4 | 第三方逐像素复刻稿，含产品不采用的五标签导航、同时收听人数、歌曲百科；仅「唱臂 + 封面主色」有价值，而这已由 `LyricStage.tsx` 的 `Needle` 组件实现并出现在 22 号稿桌面稿中 | 22 号稿 + 真实代码 |
| `14-product-vs-netease.html` | 3 | ①「和网易云有什么不同」与 ③「承诺清单」在代码中**完全不存在**（全仓无匹配），② 音质面板与 9 号稿重复 | 「全部免费」承诺已写在 9 号稿音质面板顶部 |
| `19-ui-optimization.html` | 7 | 全部是 before/after 历史对照，改动均已落地，内容已被本矩阵第六节完整保留 | 本矩阵第六、七节实施记录 |

另有 **3 屏从 18 号稿归并**（而非直接删除）：

| 归并内容 | 去向 |
|---|---|
| 歌手 · 专辑页签 | 并入 `2-content-pages.html` 的「歌手主页 · 专辑」屏，并**修正了原屏的专辑年份错误**（叶惠美 2024 → 2003 等）与专辑数（36 → 38） |
| 歌词海报 · 全息模版 | 海报三模板规格在 `22-lyrics-dynamic.html`；下载与模板切换交互在 `9-system-all.html` |
| 歌词海报 · 极简诗意模版 | 同上（原稿为浅色稿，与 `LyricPosterModal.tsx` 的深色极简实现不符，已随归并消除） |

去重后同步修复：`2-content-pages.html` 中指向不存在文件 `stage-netease-1to1.html` 的两处死链 → 改指 22 号稿。

### 10.2 去重后补齐的 3 屏（同日第四轮）

| 新增屏 | 位置 | 补的是什么 | 为什么必须补 |
|---|---|---|---|
| 找回密码 · 三种方式 | `3-overlays.html` | 恢复码 / 密保答案 / 管理员 15 分钟临时链接三选一 + 新密码 | `AuthModal.tsx` 已实现三种方式，但原型只有一句「忘记密码？」红字；安全关键路径空白，实现者必然漏 |
| 注册成功 · 一次性恢复码 | `3-overlays.html` | 8 组一次性恢复码 + 复制 / 下载 / 我已安全保存 | 注册后**只展示一次**，漏做会导致用户永久无法自助找回密码 |
| 设置 · 播放（已实现项补齐） | `7-settings-all.html` | 播放倍速 / 音效均衡器 / 睡眠定时 / 外接音频输出声卡 / 播完自动续播；明暗外观改为三态分段控件 | 五项均已在 `ViewPages.tsx` 实现但无原型；明暗原型写成单一开关，与真实三态不符 |

去重 + 补缺后结果：**17 份文件 · 80 屏**。

---

## 十一、最小改动原则的落实方式

1. **只加页面，不改已定稿**：`proto.css` 的令牌、圆角、字号阶梯一行未动；新文件仅在本地 `<style>` 内补结构类。
2. **结构与代码对齐**：新屏的模块顺序、文案、按钮位置直接取自组件实现，不另行发明。
3. **补的是「有入口、无页面」**：先盘点真实入口，再对照已有 ph-label，只补确实没有的，不重复画已有的。
4. **缺口显式列出**：第七节保留未覆盖的分支，第八节列出「原型有、代码无」的待接入项，避免「看起来全覆盖」的假象。
5. **非视觉问题单列**：UI 优化只提可量化的改动（对比度、热区、安全区），不重做信息架构；原对照稿已删除，记录留在第六节。
6. **一份能力只留一个权威落点**：歌词一律以 `22` 为准；海报规格在 `22`、下载交互在 `9`；歌手专辑网格在 `2`、专辑内页在 `18`；避免两处维护同一屏。

---

## 十二、2026-12-09 原型修订记录（P0 / P1 / P2）

| 阶段 | 改动 | 涉及文件 |
|---|---|---|
| P0 | 新建歌词实现基准：桌面双栏 / 窄屏上下 / Android 详情层、四态、设置归属、海报三模板、系统歌词四路径、关键动作与验收点 | `22-lyrics-dynamic.html`（新增） |
| P0 | 歌词请求状态从音频解析状态拆出；失败不再显示为「纯音乐」；提供只重试歌词的操作 | `src/types/music.ts`、`src/hooks/usePlayer.ts`、`src/components/netease/LyricStage.tsx`、`src/app/page.tsx` |
| P0 | 逐字流转与频谱波动分别读写 `stageWordFlow` / `stageLyricWave` | `src/components/features/ViewPages.tsx` |
| P0 | 舞台设置入口 → 外观分区；悬浮歌词设置入口 → 歌词分区 | `src/app/page.tsx` |
| P0 | 12 / 13 标注为视觉参考（后于去重轮删除） | `12-stage-v2.html`、`13-netease-faithful.html` |
| P1 | 系统歌词四条路径拆分；海报移除二维码与原型内分享，标注 1080×1440 三模板 | `9-system-all.html` |
| P1 | 通知栏 / 锁屏副标题改为当前歌词（对齐 MediaSession 实际字段） | `9-system-all.html` |
| P1 | 本地音乐权限未授予态 + 六分支运行态表；标注组件存在但入口未接入 | `10-finals-all.html`、`6-me-all.html` |
| P1 | 评论加载骨架与失败态 | `8-misc-all.html` |
| P1 | 歌单导入失败态 + 五条真实错误文案表 | `17-playlist-inline.html` |
| P1 | 脚本编辑器运行失败态（原因 + 建议 + 尝试轨迹 + 可展开 musicInfo） | `18-gap-fill.html` |
| P1 | 海报极简模板改为与实现一致的深色留白 | `18-gap-fill.html` |
| P2 | 跨屏断点表、焦点顺序与读屏语义、减少动态效果降级、离线边界表 | `22-lyrics-dynamic.html` |
| P2 | 断网态区分「已下载」与「仅目录缓存」 | `16-runtime-states.html` |
| P2 | 索引与覆盖矩阵更新（去重后 17 个文件 / 80 屏 + 规范稿、参考稿标注、待接入清单） | `index.html`、本文件 |

---

## 十三、2026-12-09 全量核查后的实现落地（同日第二轮）

计划与逐项结果见 [2026-12-09-prototype-audit-and-implementation.md](2026-12-09-prototype-audit-and-implementation.md)。

| 阶段 | 任务 | 改动 | 涉及文件 |
|---|---|---|---|
| 核查 | 全量核查 20 个原型文件 | 产出 A1–A11 差异清单（见第九节） | — |
| 阶段1 | T1.1 歌词区无障碍语义 | 容器补 `role="region"` + `aria-label`；歌词行补 `tabIndex`/`role="button"`/`aria-current` + Enter/Space 激活 seek + 焦点环 | `src/components/netease/LyricStage.tsx` |
| 阶段1 | T1.2 海报文案对齐规格 | 「可直接分享到社交平台」→「1080 × 1440 PNG · 本地生成；分享由下载后系统或用户完成」 | `src/components/netease/LyricPosterModal.tsx` |
| 阶段1 | T1.3 三布局与四态测试 | 新增 `lyricStageLayout.test.mjs`（20 项），含变异验证 | `operations-deployment/deploy/tests/lyricStageLayout.test.mjs`（新增） |
| 阶段2 | T2.1–T2.2 评论加载骨架 + 失败重试 | 转圈改骨架；失败加「重新加载」（nonce 重取，不重载页面）；并发响应加请求序号保护 | `src/components/netease/CommentsPanel.tsx` |
| 阶段2 | T2.3 专辑曲目失败内联错误 | 新增 `albumError` + `retryAlbum`；页面渲染内联错误与「重试」，不再只靠 toast | `src/hooks/useCatalog.ts`、`src/app/page.tsx` |
| 阶段2 | T2.4 公共歌单详情失败重试 | 补 nonce 重取与「重试」按钮 | `src/components/netease/PlaylistSquare.tsx` |
| 阶段2 | T2.5 失败态回归测试 | 新增 `runtimeErrorStates.test.mjs`（25 项） | `operations-deployment/deploy/tests/runtimeErrorStates.test.mjs`（新增） |
| 阶段3 | T3.1 本地音乐接入 | 新增独立路由 `/local-music`；「我的」页加入口卡片 | `src/app/local-music/page.tsx`（新增）、`src/app/page.tsx` |
| 阶段3 | T3.2–T3.5 原型与矩阵同步 | 本地音乐改「已接入」；多选编辑改「待实现规格」；首次引导已接入 `FirstRunGuide`；歌曲百科明确「本期不做」 | `6-me-all.html`、`8-misc-all.html`、`10-finals-all.html`、本文件 |
| 阶段4 | 验证 | 全量测试 / lint / 类型 / 原型结构与编码校验，结果见交付说明 | — |

---

## 十四、2026-12-09 第三轮：冗余原型清理（去重）

| 动作 | 结果 | 说明 |
|---|---|---|
| 删除整份 | `12-stage-v2.html`（2 屏）、`13-netease-faithful.html`（4 屏）、`14-product-vs-netease.html`（3 屏）、`19-ui-optimization.html`（7 屏） | 删除前逐项核对信息去向，见第 10.1 节 |
| 归并 | 18 号稿的「歌手 · 专辑页签」「歌词海报 · 全息」「歌词海报 · 极简」3 屏 | 分别并入 2 号稿（并修正专辑年份错误）、22 号稿（规格）与 9 号稿（交互） |
| 修复 | `2-content-pages.html` 中 2 处指向不存在文件 `stage-netease-1to1.html` 的死链 | 改指 22 号稿 |
| 截图 | 清理 `shots/prototype/` 中 10 张已删原型的残留截图 | `stage-v2-*` / `nc-*` / `14-vs-netease` / `19-ui-optimization` |
| 结果 | **20 份 / 96 屏 → 17 份 / 80 屏**（-3 份、-16 屏） | 校验：标签全平衡、内部链接 0 断链、mojibake 0 |

补缺 3 屏与截图清理明细见第 10.2 节。

---

## 十五、剩余缺口清单与排期（2026-12-09 第四轮）

完整方案见 [2026-12-09-prototype-gaps-and-next-plan.md](2026-12-09-prototype-gaps-and-next-plan.md)。摘要：

| 优先级 | 编号 | 缺口 | 状态 / 方案 |
|---|---|---|---|
| P0 | G1 | 账号找回三方式（恢复码 / 密保 / 管理员 15 分钟临时链接） | ✅ 原型已补（3 号稿）；实现严格按原型：方式选择器 → 凭据 → 新密码 ≥8 位；临时链接模式不显示凭据输入框 |
| P0 | G2 | 注册成功的一次性恢复码（8 组，关闭后不可再查看） | ✅ 原型已补（3 号稿）；复制 + 下载双通道；服务端不得提供二次查询 |
| P0 | G3 | 找回失败的降级路径 | ⏳ 待后端支持管理员临时链接下发，否则用户会卡死 |
| P1 | G4 | 明暗外观原型写成单一开关 | ✅ 已修正为三态分段控件（7 号稿） |
| P1 | G5 | 倍速 / 均衡器 / 睡眠定时 / 输出声卡 / 自动续播无原型 | ✅ 已补屏（7 号稿）；均衡器在 Android 壳显示不可用说明（代码已有 `isNativeShell` 分支） |
| P1 | G6 | 音量在设置页与播放器条双入口 | ⏳ 建议设置页给滑杆、播放器条保留图标，避免两处数值不同步 |
| P1 | G7 | 三个列表页错误块缺 `role="alert"` | ✅ 已修（`ArtistSquare` / `StyleSquare` / `PlaylistSquare`） |
| P2 | G8 | 多选编辑未实现 | ⏳ 需产品先定批量动作范围，再做「长按进入多选态 → 顶部计数 + 全选 → 底部批量条 → 逐项结果反馈」 |
| P2 | G9 | 首次启动引导未实现 | ✅ 已接入 `FirstRunGuide.tsx`：只展示一次、可跳过，与 PWA 安装引导事件互斥 |
| P2 | G10 | 管理员控制台无移动端原型 | ✅ 属桌面后台另一工作线，不纳入本原型集 |
| P2 | G11 | 桌面 Web 页面仍多为竖屏稿 | ⏳ 矩阵写明「桌面 Web 响应式，竖屏稿为准」，仅榜单详情 / 歌单详情 / 设置中心按需补宽屏 |

### 15.1 本轮（第四轮）已落地的增量

| 项 | 内容 | 涉及文件 |
|---|---|---|
| N3 | 缺口清单 G1–G11 写入矩阵第十五节；同轮修正章节编号重复与顺序错乱（两个「九」、十二/十三错位） | 本文件 |
| B1 | **点歌词 → seek 端到端接线**：原生 `NativeAudio.seek` 失败不再静默吞掉，改为回滚到真实位置 + 明确提示；Web 无可定位音源时同样提示（此前点歌词「没反应」且无从判断原因） | `src/hooks/usePlayer.ts` |
| B1' | 新增 8 条断言锁住 seek 接线与失败语义（`lyricStageLayout.test.mjs` 20 → 28 项），含变异验证 | `operations-deployment/deploy/tests/lyricStageLayout.test.mjs` |
| C1 | **原型↔实现一致性检查脚本**（29 项）：校验文件数 / 屏数 / 断链 / 已删除稿引用 / 「本期不做·待实现·已接入」判定与代码现状一致 / 关键交互有实现锚点 / 矩阵与索引同步 | `operations-deployment/deploy/tests/prototypeMatrix.test.mjs`（新增） |
| C2 | 上述脚本接入 `pnpm test`，使「回填矩阵」从口头约定变成 CI 强制项：一旦某能力真的落地而文档未同步，测试即失败 | `package.json` |
| C3 | 一份能力只保留一个权威落点；状态标注、失败恢复、三处同步、测试门槛与真机分层验证写入开发约定 | `project-documentation/docs/原型与实现开发约定.md` |

至此，本矩阵的 G1–G11 全部可追溯到「已落地 / 待产品决策 / 待真机验证」三种明确状态。

### 15.2 第五轮：真机验证发现并修复的歌词缺陷

真机（22021211RC / Android）验证 B 方向时发现：**LRC 开头常带一段长达数十秒的「制作信息块」**（作词 / 作曲 / 曲 / 编曲 / 制作人 / 吉他 / 录音 …），旧实现把它们逐行当歌词显示。实测样本：网易云 ID 2668397359《晴天 (原唱 周杰伦)》的前 14 行（约前 30 秒）全是制作信息，导致：

- 全屏歌词页在开唱前显示「曲：周杰伦」等名单；
- **锁屏 / 通知栏副标题同样显示制作信息**（真机原生 MediaSession 的 artist 位实测为「曲：周杰伦」）。

修复口径（保守，只动开头连续块，避免误伤正文里的巧合文本）：

| 项 | 内容 | 文件 |
|---|---|---|
| 修复 | `parseLrc` 过滤开头连续的制作信息块与标题行；角色词表覆盖中英文常见写法 | `src/lib/lrcParser.ts` |
| 顺带 | 类型导入改为 `import type`，使模块可被 Node 测试直接加载 | `src/lib/lrcParser.ts` |
| 回归 | 新增 `lrcParser.test.mjs`（16 项）：真机样本、英文样本、不误伤普通歌词、译文对齐与逐字时间轴不受影响 | `operations-deployment/deploy/tests/lrcParser.test.mjs`（新增） |
| 规范 | 歌词 READY 态补「制作信息块必须过滤」的说明 | `22-lyrics-dynamic.html` |

真机 B 方向验证的其余结论：

| 项 | 结论 |
|---|---|
| B2 锁屏词通道 | **WebView 无 `navigator.mediaSession`**，Android 端锁屏词走原生 Media3 会话（`BackgroundAudioService`）；Web 端才用 `navigator.mediaSession`。探针已改为读原生会话。 |
| B2 歌词投递 | 确认歌词确实进入原生会话 artist 位（真机读到「曲：周杰伦」，即修复前的制作信息行）——通道通，数据源已在后续用 LRC 过滤修复。 |
| B2 LRC 制作信息过滤 | 真机样本的前 14 行制作信息被误作歌词；`parseLrc` 现在只过滤开头连续制作信息/标题行；16 项回归测试覆盖真机样本、英文样本、译文与逐字时间轴。 |
| B3 悬浮窗权限 | 原生具备 `canDrawOverlays` 查询与 `ACTION_MANAGE_OVERLAY_PERMISSION` 跳转能力；设置页入口需用 `title="设置中心"` 选择器（App 底栏是图标按钮，非文本）。真机入口探针需先导航设置页后验证。 |
| B4 均衡器 | `ViewPages.tsx` 已有 `isNativeShell` 分支输出「当前 Android 原生播放器暂不支持均衡器预设」。真机入口探针需先导航设置页后验证。 |

> 真机验证脚本：`quality-verification/verify/probe-device-b-direction.mjs`（B 方向三项）。
> 无线调试端口会漂移，每次验证前需重新 `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>`。
