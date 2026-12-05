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

## 五、仍属「能力级缺口」的部分

以下不是页面缺失，而是**原型未逐屏展开**的交互分支，按最小改动原则暂不补：

| 项 | 说明 | 建议 |
|---|---|---|
| 搜索多平台 scope 切换 | `2` 有筛选行，但「全平台 / 单平台」切换后的结果差异未单独出屏 | 下一轮如需评审 scope 交互再补 |
| 音源脚本编辑器全屏态 | `3` 有脚本编辑卡片，未画全屏代码编辑 | 属于低频开发者功能，暂不单独出屏 |
| 歌手专辑内页 | `2` 有专辑页签，专辑曲目列表未单出 | 与歌单详情同构，复用 `4` |
| 歌词海报模板选择 | `9` 只给了成品，未画「换样式」后的选择层 | 传播优先，可延后 |

---

## 六、文件清单（按批次）

| 文件 | 屏数 | 内容 |
|---|---|---|
| `1-main-nav.html` | 8 | 四个主视图 + 设置分区 |
| `2-content-pages.html` | 6 | 搜索三态、歌手两页、榜单详情 |
| `3-overlays.html` | 7 | 登录、音源、操作、队列、加歌单、试听台、诊断 |
| `4-detail-pages.html` | 2 | 歌单 / 专辑详情 |
| `5-discover-all.html` | 3 | 歌手专区、风格广场、广场歌单详情 |
| `6-me-all.html` | 3 | 听歌排行、收藏、本地音乐 |
| `7-settings-all.html` | 5 | 设置五个分区 |
| `8-misc-all.html` | 6 | 评论、搜索建议、空态、引导三步 |
| `9-system-all.html` | 5 | 音质、桌面歌词、海报、通知栏、锁屏 |
| `10-finals-all.html` | 5 | 本地播放器、雷达漫游、错误页、多选、PWA |
| `11-interactions.html` | 6 | 拖拽、Toast、下拉刷新、相似、歌手详情、试听台展开 |
| `12-stage-v2.html` | 2 | 歌词 / 唱片舞台 |
| `13-netease-faithful.html` | 4 | 网易云结构复刻（已去商业化） |
| `14-product-vs-netease.html` | 3 | 对比页、音质全免费、承诺清单 |
| `15-discover-complete.html` | 3 | 轮播、六格入口、猜你喜欢、每日博客、风格 |
| `16-runtime-states.html` | 3 | 断网、更新、待重试 |
| `17-playlist-inline.html` | 2 | 创建 / 导入展开态 |

合计 **78 屏**，截图见 `design-reference/design/shots/prototype/`。

---

## 七、最小改动原则的落实方式

1. **只加页面，不改已定稿**：`proto.css` 的令牌、圆角、字号阶梯一行未动；新文件仅在本地 `<style>` 内补结构类。
2. **结构与代码对齐**：新屏的模块顺序、文案、按钮位置直接取自组件实现，不另行发明。
3. **补的是「有入口、无页面」**：先盘点真实入口，再对照已有 ph-label，只补确实没有的，不重复画已有的。
4. **缺口显式列出**：第五节保留未画的分支，避免「看起来全覆盖」的假象。
