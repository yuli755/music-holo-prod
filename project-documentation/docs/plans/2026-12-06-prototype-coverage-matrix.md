# 高真原型覆盖矩阵（对照产品已实现功能）

日期：2026-12-06
回答的问题：**原型是否覆盖了产品全部页面？** 结论：本轮补完后，产品已实现的每个入口都有对应原型屏；仍存在的能力级缺口已在第四节列出。

覆盖口径：以 `src/app/page.tsx` 的视图状态、`src/components/netease` 的模块、`src/components/PwaPrompts.tsx` 的运行态为准，逐个对应到 `design-reference/design/prototype/` 下的具体屏。

---

## 一、视图层（8 个 ViewKey）

| 视图 | 实现位置 | 原型 | 状态 |
|---|---|---|---|
| discover 推荐/发现 | `page.tsx` 推荐分支 | `1-main-nav` 发现·推荐；`15` 完整首屏 / 冷启动 / 博客+风格 | ✅ 完整 |
| library 音乐库 | `page.tsx` library 分支 | `1-main-nav` 榜单曲目 / 歌单广场；`2` 榜单详情；`5` 歌手专区 / 风格广场 / 歌单详情 | ✅ 完整 |
| me 个人中心 | `page.tsx` me 分支 | `1-main-nav` 最近播放 / 我的歌单；`6` 听歌排行 / 我的收藏 / 本地音乐；`17` 创建 / 导入展开态 | ✅ 完整 |
| settings 设置 | `ViewPages.tsx` | `1-main-nav` 分区总览 / 播放；`7` 外观 / 歌词 / 音源 / 账号 / 关于 | ✅ 完整 |
| search 搜索 | `page.tsx` search 分支 | `2` 正常 / 加载骨架 / 部分失败；`8` 搜索建议与历史 | ✅ 完整 |
| artist 歌手 | `page.tsx` artist 分支 | `2` 歌手主页热门 / 专辑；`11` 歌手专区详情 | ✅ 完整 |
| favorites 收藏 | `library` hook | `6` 我的收藏 | ✅ 完整 |
| history 历史 | `library` hook | `6` 听歌排行；`1-main-nav` 最近播放 | ✅ 完整 |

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
| SimilarDiscover 相似歌曲 | `DiscoverExtras.tsx` | `11` 相似歌曲 | ✅ |
| 热门曲目表 | `page.tsx` trackTableBlock | `1-main-nav` 推荐 | ✅ |

---

## 三、播放与弹层

| 模块 | 实现位置 | 原型 | 状态 |
|---|---|---|---|
| 歌词舞台（逐字点亮 / 景深） | `LyricStage.tsx` | `12` 歌词视图 / 唱片视图 | ✅ |
| 网易云结构播放页（黑胶 / 封面 / 歌词） | `LyricScene.tsx` | `13` 四屏 | ✅ |
| 播放队列 | `QueueDrawer` / `StageQueueSheet` | `3` 播放队列 | ✅ |
| 歌曲操作面板 | `TrackActionSheet.tsx` | `3` 歌曲操作 | ✅ |
| 添加到歌单 | `PlaylistPicker.tsx` | `3` 添加到歌单 | ✅ |
| 音源中枢（含 LX 脚本导入 / 编辑） | `SourceHubDrawer.tsx` | `3` 音源中枢 | ✅ |
| 播放诊断 | `ResolveDiagnosticsModal.tsx` | `3` 播放诊断；`2` 部分失败 | ✅ |
| 登录 / 注册 | `AuthModal.tsx` | `3` 登录 / 注册 | ✅ |
| 评论 | `CommentsPanel.tsx` | `8` 评论面板 | ✅ |
| 试听台 | `AuditionBench.tsx` | `3` 试听台；`11` 展开态 | ✅ |
| 歌词海报 | `LyricPosterModal.tsx` | `9` 歌词海报 | ✅ |
| 桌面歌词悬浮窗 | `FloatingLyric.tsx` | `9` 悬浮窗；`7` 歌词分区内的开关 | ✅ |
| 音质选择 | `QualitySourceSheet.tsx` | `9` 音质选择；`14` 全免费面板 | ✅ |
| 歌曲百科 | 播放页胶囊 | `13` 歌词视图 | ✅ |

---

## 四、运行态与系统级（本轮补全）

| 状态 | 实现位置 | 原型 | 状态 |
|---|---|---|---|
| 断网顶条 | `PwaPrompts.tsx` | `16` 断网态 | ✅ 本轮新增 |
| 新版本就绪浮条 | `PwaPrompts.tsx` | `16` 更新提示 | ✅ 本轮新增 |
| 待重试队列（全局失败不跳过） | `usePlayer` + `failureClass.ts` | `16` 待重试队列 | ✅ 本轮新增 |
| 通知栏 / 锁屏控制 | `useNativeBackground` | `9` 通知栏 / 锁屏 | ✅ |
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
| 歌词海报三模版 + 编辑面板 | `LyricPosterModal.tsx` | `18` 全息 / 极简诗意两屏 | ✅ |
| 音源脚本编辑器（工具条 / 代码框 / 测试结果） | `SourceHubDrawer.tsx` | `18` 编辑器成功态 | ✅ |
| 长列表翻页条 | `PagerBar.tsx` | `18` 最近播放翻页 | ✅ |
| 相似歌曲 + 相似艺人 | `DiscoverExtras.tsx` | `18` 两段同卡 | ✅ |
| 主题 / 场景 / 歌词字体命名对齐代码 | `lyricScene.ts`、`HoloThemeSwitch.tsx` | `7` 已修正为真实名称与数量 | ✅ |

## 六、UI 优化建议（`19-ui-optimization.html`）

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

以下不是页面缺失，而是**原型未逐屏展开**的交互分支，按最小改动原则暂不补：

| 项 | 说明 | 建议 |
|---|---|---|
| 折叠屏 / 横屏 | 全部原型按 390×844 竖屏设计 | 实现在 `max-w-[1180px]` 居中，播放条已同步限宽（`PlayerBar.tsx`） |
| 无障碍焦点态 | 原型只画静态，未体现键盘/读屏焦点框 | 全局 `:focus-visible` 已存在（3px 青色描边）；键盘路径见下方实施记录，读屏仍需真机 TalkBack 实测 |
| 动效时序 | 逐字点亮、入场、下拉刷新只画了静态帧 | 动效参数在 `globals.css` 的 `data-form` 里，按代码为准 |

### 键盘可达性实施记录（2026-12-06）

原型不覆盖键盘态，但回归检查发现了两处真实断点，已修复：

| 缺陷 | 根因 | 修法 |
|---|---|---|
| 桌面列表行可聚焦、回车无反应 | `<li tabIndex={0}>` 只绑 `onClick` | 补 `onKeyDown`（Enter / Space → 播放），并用 `e.target !== e.currentTarget` 防止行内按钮的按键冒泡成播放 |
| 焦点在任何按钮上按 Space 都无法激活 | `page.tsx` 全局快捷键「空格 = 播放/暂停」无条件 `preventDefault()`，吞掉按钮的原生激活 | 焦点在 `button / a[href] / [role=button] / [role=slider]` 内时，Space 与方向键交还给控件；同时修掉进度条上按 → 被全局再 seek 一次（+10s）的问题 |

验收：`npm run verify:keyboard`（需 dev server）10 项断言；`a11yContrast.test.mjs` 的单元断言锁住行按键与选区对比度。

---

## 八、文件清单（按批次）

| 文件 | 屏数 | 内容 |
|---|---|---|
| `1-main-nav.html` | 8 | 四个主视图 + 设置分区 |
| `2-content-pages.html` | 6 | 搜索三态、歌手两页、榜单详情 |
| `3-overlays.html` | 7 | 登录、音源、操作、队列、加歌单、试听台、诊断 |
| `4-detail-pages.html` | 2 | 歌单 / 专辑详情 |
| `5-discover-all.html` | 3 | 歌手专区、风格广场、广场歌单详情 |
| `6-me-all.html` | 3 | 听歌排行、收藏、本地音乐 |
| `7-settings-all.html` | 5 | 设置五个分区（主题/场景/字体名称已对齐代码） |
| `8-misc-all.html` | 6 | 评论、搜索建议、空态、引导三步 |
| `9-system-all.html` | 5 | 音质（四档全免费）、桌面歌词、海报、通知栏、锁屏 |
| `10-finals-all.html` | 5 | 本地播放器、雷达漫游、错误页、多选、PWA |
| `11-interactions.html` | 6 | 拖拽、Toast、下拉刷新、相似、歌手详情、试听台展开 |
| `12-stage-v2.html` | 2 | 歌词 / 唱片舞台 |
| `13-netease-faithful.html` | 4 | 网易云结构复刻（已去商业化） |
| `14-product-vs-netease.html` | 3 | 对比页、音质全免费、承诺清单 |
| `15-discover-complete.html` | 3 | 轮播、六格入口、猜你喜欢、每日博客、风格 |
| `16-runtime-states.html` | 3 | 断网、更新、待重试 |
| `17-playlist-inline.html` | 2 | 创建 / 导入展开态 |
| `18-gap-fill.html` | 9 | 搜索 scope、歌手专辑、海报模版、脚本编辑器、翻页、相似 |
| `19-ui-optimization.html` | 7 | 四组「现状 vs 建议」对照 + 对比度表 |

合计 **89 屏**（脚本核对：逐文件统计 `<div class="phone">`），截图见 `design-reference/design/shots/prototype/`。

---

## 九、最小改动原则的落实方式

1. **只加页面，不改已定稿**：`proto.css` 的令牌、圆角、字号阶梯一行未动；新文件仅在本地 `<style>` 内补结构类。
2. **结构与代码对齐**：新屏的模块顺序、文案、按钮位置直接取自组件实现，不另行发明。
3. **补的是「有入口、无页面」**：先盘点真实入口，再对照已有 ph-label，只补确实没有的，不重复画已有的。
4. **缺口显式列出**：第七节保留未覆盖的分支（折叠屏、无障碍焦点、动效时序），避免「看起来全覆盖」的假象。
5. **非视觉问题单列**：`19-ui-optimization.html` 只提可量化的改动（对比度、热区、安全区），不重做信息架构。
