# 网易云音乐 × QQ音乐 UI 设计参照调研报告

> 调研方式：通过无线 adb 调试，对真机上安装的网易云音乐（v9.x）与 QQ音乐 进行界面抓取
> （`uiautomator dump` UI层级 + `screencap` 截图），共 27 份原始素材，存于 `ref-design-source/`。
> 抓取时间：2026-10-21 下午；设备：Redmi K40S（Android 14，1080×2400，440dpi）。

## 素材索引

| 界面 | 网易云文件 | QQ 文件 |
|---|---|---|
| 首页/发现 | `ne-now.txt` `ne-now.xml` `ne-now.png` | `qq-home.txt` |
| 播放页 | `ne-player.txt` | `qq-player2.xml`（完整版） |
| 歌曲操作面板 | `ne-more.txt` | `qq-quality.txt` |
| 播放器皮肤 | `ne-style.txt` | `qq-skin.txt` |
| 音质选择 | —（操作面板内"音质：极高"行） | `qq-quality3.txt` |
| 评论页 | `ne-comment.txt` | — |
| 侧边抽屉 | `ne-drawer3.txt` | — |
| 设置分组 | `ne-settings.txt` | — |
| 桌面歌词 | 上午 dex 分析（`.tmp-nm2/`）+ 本报告文案证据 | — |
| **桌面与歌词设置页** | **`ne-lyric-settings.txt/.png`（二次补抓，真机实测）** | — |
| **播放页完整态（时间问候/副歌进度/K歌）** | — | **`qq-ly2.txt`（二次补抓）** |

### 二次补抓（2026-10-21 傍晚，无线调试，Redmi K40S）

本次补抓新增的实测数据：

1. **网易云「桌面与歌词」设置页**（RN 页面，`ne-lyric-settings.txt`）——此前缺失的关键拼图：
   - 分组「桌面与歌词」：**状态栏歌词**（未开启）/ **桌面歌词**（开启，`DC_Switch_NativeSwitch`）/ 锁屏显示 / 小组件管理
   - 分组深色模式（开启）；自定义导航栏；**底部导航栏显示漫游**（开启）
   - 分组「外部设备」：蓝牙及线控设备控制（关闭，附说明"关闭后，无法通过线控耳机或蓝牙设备进行播放/暂停/切歌等操作"）/ 允许蓝牙耳机/音响/手表控制播放（开启）/ 允许蓝牙车载设备自动播放 / **外接设备蓝牙歌词**（关闭）/ 车载蓝牙播放器 / 车载蓝牙管理
   - 结论：网易云把"歌词"相关开关全部收在一个「桌面与歌词」分组里，设置项命名全部用**用户语言**（不说"悬浮窗权限"而说"桌面歌词"）；外部设备单独分组且每个开关都带"关闭后会怎样"的说明文案。
2. **QQ 播放页完整态**（`qq-ly2.txt`）：补抓到此前没露出的元素——
   - **时间问候语**："18:20:08 2026-10-21 +此刻状态" + 「日暮时刻把音乐灌入双耳，好好洗去一日疲惫。」（按时段生成的文案，贴在封面区上方）
   - 歌曲行完整形态：歌名+歌手+**关注按钮** + 在听人数2k人 + 音质设置(标准) + 音效(原声) + 观看mv(视频) + 收藏200w+
   - **歌词 pill 带"续时长"状态**：免费听模式下"歌词"开关旁直接显示剩余时长引导
   - 进度条带**副歌时间标记**；顶部有「个性偏好调节」入口
   - 行动作行：K歌 / 唱这首歌 / 音效已关闭 / 下载 / 评论999+ / 更多
3. QQ 桌面歌词设置详情页未能抓到：QQ 播放页操作面板的「播放设置」行被 MV 播放页/用户操作多次打断；已知 QQ MediaSession 带「桌面歌词」自定义动作（上午媒体会话 dump 证据），其设置项范围与网易云同类。

---

## 一、网易云音乐：可借鉴的 UI 结构（真实抓取数据）

### 1.1 播放页（PagerBar/PlayerActivity）—— 本次最重要的参照

抓取时正在播放《Leave Me Alone - TC》，界面层级（bounds 均为实测）：

```
toolbar         [0,0][1080,223]       返回 | 标题(当前歌单) | 续时长 | 分享
├─ 黑胶层 player_container_vinyl
│   ├─ discHead(唱针)   [287,333][792,786]
│   ├─ smallAlbumDisc1(黑胶盘)  [0,565][1080,1450]
│   └─ smallAlbumCover1(封面嵌在盘中心) [172,639][907,1375]
├─ 动态封面层 commonCoverView（videoCover 视频封面 + 4层渐变蒙层）
│   ├─ headerView [0,0][1080,211] / topGradientView / bottomGradientView
│   └─ CommonCoverMiniLyric（封面模式下歌词条）[36,306][1044,499]
├─ 歌词层 lrc_container [0,0][1080,2400]
└─ 控制区 playerControlContainer [0,1625][1080,2356]
    ├─ 歌曲信息行：歌名[0,1641][650,1688] + 歌手 + 红心(800w+)[716..878] + 评论(10w+)[878..1080]
    ├─ 进度条 [36,1810][1044,1865] + 时间 00:53–03:33
    ├─ 音质按钮「极高」[457,1864][623,1934]  ← 进度条正下方居中
    ├─ 播放行：模式/上一首/播放(最大)/下一首/播放列表  [y=1983..2148]
    └─ 底部入口：连接设备/相似推荐/歌曲信息/更多菜单  [y=2205..2299]
```

**三个关键设计决策：**
1. **三视图共存**：黑胶（vinyl）、动态封面（cover）、歌词（lrc）三个 container 同时存在于一个 Activity，靠切换显隐——不是三个页面。这意味着状态（播放位置/歌词/动画）不中断。
2. **唱针 + 盘心封面**：唱针 `discHead` 悬在盘子上方，封面 `smallAlbumCover1` 嵌在黑胶盘中心（不是一张光秃秃的唱片）。这是"经典黑胶"样式的全部实现。
3. **社交数据与控制同级**：红心 800w+ 和评论 10w+ 与播放控制同区（y=1625..1782），数字直接贴在图标下。

### 1.2 更多菜单（歌曲操作底部面板）

- 头部：歌名 + 歌手 + 右侧「赞赏TA」+ 副标题「开通VIP畅享千万曲库下载特权，VIP仅¥0.22/天」
- 快捷图标行（4个等距）：**收藏 / 下载 / 分享 / 一起听**
- 列表项：歌手：TC / 专辑：…（信息行）/ 开始相似歌曲漫游 / **音质：极高** / 音效 / **播放器样式** / 红心动效 / 单曲购买 / 定时关闭

### 1.3 播放器样式页（皮肤体系）

- 分类 tab：**经典 / 复古 / 创意 / 限定 / 艺术家 / 音波**
- 经典类：经典黑胶（使用中，可自定义，支持横屏）/ 全屏封面 / 唱片封面
- 复古类：简约·曜石黑（"复刻20世纪的传奇设计"）/ 复刻·黑金磁带（"向热爱音乐的朋友致敬"）/ 复刻·千禧Pod（"流行于2000年前后"）
- 每个皮肤有命名 + 一句文案 > 技术说明：皮肤卖的是**情绪**，不是功能列表。

### 1.4 评论页

- 头部：歌名 + 歌手；「评论(105141)」+ 排序 tab：**推荐 / 最热 / 最新**
- 评论项要素：用户名 + **「主创说」身份徽章**（歌手本人评论高亮）+ 日期 + 点赞数 + 内容 + 「展开1666条回复」
- 双 tab：**评论 / 笔记**（笔记=视频图文流，2866 条）
- 底部输入框placeholder："听了这么多，可能你有话想说" + 发送按钮
- feed 内嵌广告卡（带"广告"tag）——网易云的商业化密度参考

### 1.5 首页与抽屉

- 首页 6 tab：推荐 / 音乐 / 播客 / 听书 / **免费听** / AI写歌
- **每日推荐 + 心动模式** 双大卡片（"今日限定好歌推荐" / "红心歌曲和相似推荐"）
- 个性歌单 feed：**每首歌带音质徽标**（抓到的：SQ、Hi-Res）+"超72%人播放/昨日百万播放"等社交理由
- 免费听商业化：「免费听时长已用完」+「看广告续2天」常驻条
- 抽屉菜单：VIP卡（¥6.8续费）+ 会员任务/权益/福利/**黑胶时光机(每周听歌报告)**/特权 + 我的消息/我的云贝(300云贝待领取)/**装扮中心(初音未来装扮上新)**/创作者中心/AI写歌/最近播放(5台设备)/定时关闭/商城/云村有票/云推歌/我的客服
- 底部 3 tab：推荐 / 笔记 / 我的

### 1.6 桌面歌词（上午 dex 分析 + 文案证据）

- 已确认的类：`DeskAndLyricSettingActivity`（桌面歌词设置）、`StatusLyricSettingActivity`（状态栏歌词）、`FloatLyricPermissionDialogActivity`
- 用户可见文案：桌面歌词已锁定 / 已解锁、锁定桌面歌词、状态栏歌词
- 配置项范围（字符串池）：行数（单/双）、字号、颜色、透明度、**锁定（触摸穿透）**、位置、卡拉OK染色、字体、描边；MediaSession 带 `lyric` 自定义动作（锁屏/车机控制）

---

## 二、QQ音乐：可借鉴的 UI 结构（真实抓取数据）

### 2.1 播放页（NewPlayerActivity）

```
顶部        返回[69,114][177,222] | 分享[902,114]
专辑封面区   [84,244][997,1229]        ← 占屏幕 49% 高度
歌曲信息     歌名[83,1251] + 歌手[83,1339] + 在听人数9k人[327,1339] + 音质设置[559,1339] + vip歌曲tag
收藏        [887,1234]「已有2900w+人收藏」← 收藏按钮带社交计数
动作行       唱这首歌 / 音效已关闭 / 下载 / 评论 / 更多   [y=1840..1950]
播放行       随机播放 / 上一曲 / 下一曲 / 歌曲队列      [y=2152..2262]
```

**关键差异（vs 网易云）：**
1. **封面区占近一半屏幕**——视觉优先，歌词收成底部宽「歌词」pill [83,2215][996,2265]（点击才展开歌词）
2. **「在听人数9k人」**——实时共听社交，紧贴歌手名
3. 收藏按钮文案带数据：「已有2900w+人收藏」——把社交证明写进按钮本身
4. 音质入口在歌曲行（不是进度条下）

### 2.2 歌曲操作面板

- 头部：歌名 + 专辑 + 「此歌曲付费后即可畅享」+「开通」
- 快捷图标（5个）：定时关闭 / 加到歌单 / 分享 / **播放器样式** / 设备投放
- 列表：专辑 / 歌手 / **音质：标准**（右侧 inline 引导「开启高品质音质听歌」）/ 设置铃声 / 单曲购买 / **横屏模式** / **倍速：正常** / 播放设置

### 2.3 音质选择页（音质体系 = QQ 最强项，聚合器必学）

```
[音效推荐] 搭配音效体验极致听感 → 大模型音效 / 近场环绕 / 地表ACG（预设卡片）
[超级会员独家尊享] 臻品母带3.0（还原声音细节, 203.8M）
             臻品音质2.0（音乐品质增强, 试用）
             臻品全景声2.0（自研空间音频）
[免费阶梯]  SQ无损品质 34.1MB · 最高24bit/48kHz
           HQ高品质  11.9MB · 最高320kbps
           标准品质   3.4MB
```

**设计要点：** ① 每档标注文件大小+规格（24bit/48kHz、320kbps），可感知；② VIP 独享档与免费档视觉分区，但不锁死（试用）；③ 音效预设与音质合并推荐。

### 2.4 播放器商店（皮肤）

- tab：黑胶 / 经典 / 自定义；分类：热门/新品/超会/明星/数专/潮玩卡通
- 皮肤带 **"N人在用"社交证明**（周杰伦系列7.2万人在用、鸣潮·绯雪10.8万…），IP 联名（鸣潮/卡通/明星）
- 顶部舞台光效横幅位

### 2.5 首页

- 频道横滑：听书/儿童/AI作歌/金币/AI唱/免费领会员
- 搜索（带"正在热搜"占位）+ AI助手 + 看广告免费听歌 + 听歌识曲
- 底部 5 tab：**首页 / 直播 / 雷达 / 社区 / 我的**（雷达=个性化发现，社区=内容流）

---

## 三、两家对比与互补点

| 维度 | 网易云 | QQ音乐 | 谁更值得学 |
|---|---|---|---|
| 播放页形态 | 黑胶唱机（唱针+盘心封面） | 巨幅封面+底部歌词pill | **网易云**（动效资产）；视觉比例学QQ |
| 歌词呈现 | 全屏歌词页为主 | 歌词可收起成pill，默认看封面 | 两者都要（可切换） |
| 音质体系 | 音质按钮"极高"（轻） | 四档阶梯+规格+文件大小（重但可感知） | **QQ**（可感知规格），聚合器应再叠加平台徽标 |
| 社交 | 评论文化(10w+)、笔记tab、红心数 | 在听人数、收藏2900w+ | **网易云**（评论链路）、QQ（实时共听） |
| 皮肤 | 情绪命名(黑金磁带/千禧Pod) | 商店+N人在用+IP联名 | 先学网易云的**命名法**，商店后置 |
| 商业化 | 免费听时长/看广告续时长/VIP ¥0.22每天 | VIP试用/臻品试用/皮肤付费 | 轻度参考（当前产品先不做重商业化） |
| 个性化 | 每日推荐/心动模式/漫游 | 雷达tab | 结合：双大卡+雷达入口 |

---

## 四、落地到 MusicHolo 的借鉴清单（按优先级）

### P0 — 本周可做（UI 层，不动架构）

1. **播放页三视图改造**（`src/components/netease/LyricStage.tsx`）
   - 现状：.lyricStage 是单一"歌词页"。
   - 借鉴：网易云的 vinyl/cover/lrc 三容器共存 + 显隐切换（不销毁重建，动画状态不中断）；QQ 的封面区占比 49%；唱针 `discHead` 起落动画（CSS 即可）；封面取色做页面背景（canvas 提取主色）。
2. **播放链路社交数据位**（`PlayerBar.tsx` + `LyricStage.tsx`）
   - 借鉴：网易云把红心数/评论数放在歌曲信息行；QQ 把"在听人数"贴歌手名。
   - 落地：播放页歌曲信息行加 评论数(CommentsPanel已有) + 收藏数；"在听人数"可作为聚合器的彩蛋（多平台收听总人次）。
3. **歌曲操作面板标准化**（新建 `TrackActionSheet.tsx`，`TrackList.tsx`/`PlayerBar.tsx` 复用）
   - 对标网易云结构：头部(歌+歌手+赞赏位) → 快捷图标行(收藏/下载/分享/定时) → 信息行(歌手/专辑/相似漫游/音质/播放器样式/定时关闭)。
4. **音质 + 音源切换面板**（新建 `QualitySourceSheet.tsx`）——**聚合器差异化核心**
   - 学 QQ 的音质阶梯卡：SQ 24bit/48kHz 34.1MB / HQ 320kbps / 标准，标注规格与体积。
   - 叠加聚合器独有：每个可用平台一行（网易云 SQ / QQ HQ / 酷狗 320K / B站无损），显示"当前播放源"，一键切换不打断（adapter 层已支持，只缺 UI）。

### P1 — 本月

5. **播放器样式页**（新建 `PlayerStylePage.tsx`）：先做网易云的分类+情绪命名（经典黑胶/全屏封面/唱片封面 + 复古·黑金磁带/千禧Pod 的命名法），"N人在用"等有用户基数后再上。
6. **评论页升级**（`CommentsPanel.tsx`）：补「主创说」徽章概念（本产品=当前歌手/主创账号评论高亮）、点赞数、展开N条回复、推荐/最热/最新排序tab、评论/笔记双tab（笔记可后置）。
7. **首页结构对齐**：网易云"每日推荐+心动模式"双大卡（`RadarAndRoaming.tsx` 的 DailyBlogCard 可升级）；歌单 feed 每项带**音质徽标**（SQ/Hi-Res）；底部导航 tab 复查（`MobileBottomNav.tsx`，QQ 是5tab含"雷达/社区"）。
8. **歌词页字号/双语控件**：网易云把字号、双语、逐字流转都收进设置分组；MusicHolo 已有 `LyricStageConfig`，保持折叠分组即可，把"歌词"快捷 pill（QQ 式）加到播放页。
9. **「桌面与歌词」设置分组**（`FloatingLyricConfig` 参照网易云 `ne-lyric-settings`）：状态栏歌词/桌面歌词/锁屏显示/小组件管理四个开关收成一个分组，命名用用户语言；外部设备类开关（蓝牙/线控/车载）单独分组并带"关闭后会怎样"说明——这正好治当前 FloatingLyricSettings "30+ 配置一墙"的问题，配置项应分组折叠 + 每个开关有后果说明。

### P2 — 有余力

9. **听歌统计/周报**（网易云"黑胶时光机·每周听歌报告"）：db 已有听歌数据，出周报卡片+分享图，低成本高传播。
10. **装扮中心/主题商店**（网易云初音未来装扮、QQ 皮肤商店）：皮肤体系成熟后再上。
11. **一起听 / 在听人数**（网易云一起听按钮已有，QQ 在听人数已有）：聚合房间，做长线。

---

## 五、一句话结论

网易云值得学**"播放器的动效美学 + 评论社交链路 + 皮肤命名法"**，QQ音乐值得学**"可感知的音质规格体系 + 封面视觉比例 + 皮肤商店运营"**；而 MusicHolo 真正的胜负手是把两家的"单曲库"能力换成**跨平台音源/音质切换面板**——这个界面两家都给不了，只有聚合器能长出来。

---

*附：抓取过程中确认的两点真机事实——① 网易云 deeplink（orpheus://）在本机版本会触发"请升级"弹窗，界面只能靠 in-app 导航，广告较多，这是本报告网易云部分截图少于明细的原因；② 抓取前请开 开发者选项→USB调试(安全设置)，否则 MIUI 禁掉 input 注入无法点击导航。*

---

## 六、P0 实施记录（2026-10-21 晚）

按第四节清单落地，以下文件均已通过 `tsc --noEmit`、`eslint`、`pnpm build`、生产服 HTTP 200 冒烟验证：

| 清单项 | 落点 | 参照来源 |
|---|---|---|
| 曲目操作面板标准化 | `src/components/netease/TrackActionSheet.tsx`（新） | 网易云 more 面板头部+快捷4图标行+列表行结构；QQ 的定时放快捷行做法（真实接入 sleepMinutes，非占位） |
| 音质+音源切换面板 | `src/components/netease/QualitySourceSheet.tsx`（新）+ `src/lib/sourceSwitch.ts`（新） | QQ 音质阶梯卡（每档规格+体积说明）；音源切换为聚合器独有，匹配口径与服务端 `lib/crossPlatform.ts` 完全一致（标题/歌手/时长/版本标签，翻唱一票否决，阈值 60） |
| 播放页三视图 | `src/components/netease/LyricStage.tsx`：顶栏黑胶/封面/歌词切换 pill（再点恢复跟随场景）、巨幅封面视图（QQ 封面占比范式）、显式视图移动端紧凑置顶 | 网易云三容器共存+切换显隐；QQ 巨幅封面 |
| 社交数据位 | `CommentsPanel.tsx` 回传 total → `LyricStage` 评论页签徽标 + 操作面板评论行 | 网易云把红心/评论数贴在图标下的数据位范式（"在听人数/收藏2900w+"两家都没有诚实数据源，未伪造） |

**接线**：`page.tsx` 向 PlayerBar/LyricStage 传入 `onPlayTrack（换源播放）/ onChangeQuality / onAddToQueue`；PlayerBar 收藏按钮旁新增「更多」入口开歌曲面板。

**已知取舍（如实记录）**：
- 评论徽标在评论面板首次打开后才显示（避免每首歌两轮跨平台匹配请求）；
- 收藏数/在听人数无诚实数据源，不展示而非伪造；
- QQ「播放设置」详情页与网易云每日推荐详情页、搜索详情页未抓到（报告第五节已注明原因）。

---

## 七、全链路联调与生产验收（2026-10-21 晚 · 第二轮）

### 7.1 验证方法（可复现）

用系统 Chrome + Playwright 驱动真实浏览器，跑通「首页 → 搜索 → 播放 → 歌词页 → 三视图 → 评论 → 操作面板 → 音质音源」全链路，断言基于真实 DOM 与真实接口响应。

> **关键坑（已验证并绕开）**：Next.js 16 dev 默认只允许 `localhost` 访问开发资源；用 `127.0.0.1` 打开页面时，`/_next/webpack-hmr` 等资源被跨源拦截，**页面看似正常但完全不水合、所有交互失效**，极容易误判为产品 bug。验证一律走 `http://localhost:<port>`，或在该环境 `next.config` 加 `allowedDevOrigins: ['127.0.0.1']`。
>
> 另一处误判来源：`usePlayer` 用 `new Audio()` 播放，音频元素**不挂在 DOM 上**，`document.querySelector('audio')` 恒为 null。判断是否在播要看进度条的 `aria-valuenow` 是否递增。

### 7.2 验收结果

| 环节 | 开发环境 | 生产环境 | 证据 |
|---|---|---|---|
| 首页渲染+水合 | 通过 | 通过 | React fiber 已挂载 |
| 搜索（全平台） | 通过 | 通过 | 60 条结果，`/api/music/search` 200 |
| 播放启动 | 通过 | 通过 | 进度 3s→8s / 4s→9s 持续递增 |
| 歌曲操作面板 | 通过 | 通过 | 收藏/队列/分享/音质音源/定时齐全 |
| 音质音源面板 | 通过 | 通过 | 当前源 1 个，9 处平台/匹配度文本 |
| 歌词页打开 | 通过 | 通过 | 35 行歌词，含作词/作曲署名 |
| 三视图切换 | 通过 | 通过 | vinyl / cover / lyric 三种实体均正确 |
| 评论加载 | 通过 | 通过 | 总数 60 |
| 播放连续性 | 通过 | 通过 | 9s→38s 无中断 |
| JS 异常 | 0 | 0 | 仅预期的 401 鉴权响应 |

**开发 10/10、生产 10/10 全通过。**

### 7.3 本轮新增的设计优化

| 项 | 落点 | 参照 |
|---|---|---|
| 列表行统一「更多」入口 | `TrackList.tsx` 新增 `onMore`，移动/桌面两种行各有 ⋮；`page.tsx` 用页面级 `trackMenuTarget` 挂 `TrackActionSheet` | 网易云与 QQ 列表行均有的 ⋮ 入口，把收藏/换源/评论从「必须先播放」解耦 |
| 操作面板动作后自动收起 | `TrackActionSheet.tsx`：队列等动作执行即 `onClose()`（收藏/分享保留面板以便连点确认） | 两家一致的面板交互闭环 |
| **封面取色沉浸氛围** | 新增 `src/lib/dominantColor.ts`（canvas 采样 + 色相分桶加权，零依赖、带缓存）；`LyricStage.tsx` 用主色渲染双层径向渐变，播放/暂停切换透明度 | QQ 与网易云「整页被专辑主色染色」的沉浸范式 |

取色实测：《海阔天空》封面 → `rgb(27, 97, 158)` 蓝调氛围层，播放中透明度 0.72，跨域图片污染时安全回退（返回 null，不染色）。

*注：氛围层仅在用户未设自定义歌词背景时启用，避免与用户图打架。*

---

## 八、P1 剩余项实施（2026-10-21 晚 · 第三轮）

| 项 | 落点 | 参照来源 | 验证 |
|---|---|---|---|
| 「切走之后还想看歌词」常驻影响说明 | `FloatingLyricSettings.tsx`：后台小窗/锁屏歌词/后台保活三条开关下方，直接写「关闭后会怎样」；补「背景深度」「歌词页字号」分组说明 | 网易云实测页（`ne-lyric-settings.txt`）：每个开关带用户语言说明 | lint 通过；需登录态/安卓壳内真机确认 |
| 评论点赞互动位 | `CommentsPanel.tsx`：点赞按钮（aria-pressed 状态化），本地点赞 = 真实 `likedCount` ±1；换歌时本地点赞态作废 | 网易云/双方评论行图标下数据位 | **开发+生产 通过**：54,670 → 54,671，再点回滚 |
| 歌词页手势 | `LyricStage.tsx`：①下滑收起（仅歌词滚到顶部时触发，避免误吞翻词）②双击收藏（网易云语义：只加不取消；`touch-action: manipulation` 防浏览器缩放劫持） | 网易云：下滑关闭舞台 + 双击歌词收藏 | **开发+生产 通过**：下滑收起生效；双击触发「已添加到我的收藏 ♥」 |

诚实性说明：
- 点赞不写后端（平台无免登录点赞接口），只在本地点赞态给 ±1；未登录时收藏走现有登录引导路径，不伪造持久化；
- 双击收藏在已收藏时不取消（与网易云一致，防止误触丢收藏），红心按钮仍可取消。

### 开发→生产验收结论

开发 10/10（dev4）→ 生产 10/10（prod3），点赞与手势在两个环境均通过；本轮改动文件 tsc/eslint 零问题。

### 顺带修掉的基线问题

- `CommentsPanel.tsx` 换歌重置由「清空列表再加载」改为渲染期派生 loading（`loadedKey` 模式），消除 `react-hooks/set-state-in-effect`；
- `formatLikes` 改为 ≥10 万才折 w（1.1 万的歌点赞 +1 之前不可见，是显示舍入而非逻辑错误）；
- 解析期播放按钮已有「正在解析」态；上游偶发 504 后自动重试成功（实测 14.1s 超时 → 6.5s 重试成功），无需加额外 UI。

---

## 九、桌面悬浮歌词 · 逐字扫色（2026-10-22 凌晨）

用户指令「桌面悬浮」→ 对照网易云/QQ桌面歌词，两者当前句都是**随演唱逐字点亮**（卡拉OK扫色），
而我们的 `OverlayLyricService` 只有整行高亮。本轮补齐。

### 关键决策：为什么扫色必须在原生做，而不是网页逐帧推进度

字与字之间只有 100~300ms。若走 Web→Native IPC 每帧一次，等于每秒 10+ 次 bridge 调用持续唤醒
WebView 的 JS 线程 —— 耗电、且 IPC 抖动会直接变成"扫色卡顿"。正确结构是「**一次数据 + 本地时钟**」：

- 网页只在**换行那一刻**推一次逐字时间轴 + 锚点（当时的音频位置、倍速、时刻）；
- 原生用 `SystemClock.elapsedRealtime`（单调时钟，免疫用户改表/NTP 跳变）自推"现在唱到哪个字"；
- 暂停冻结、恢复续爬、倍速缩放全部在原生就地处理；换行时的下一次推送天然重新校齐，误差不跨句累积。

### 数据链路

| 环节 | 实现 |
|---|---|
| 数据源 | `LyricLine.chars`（`src/types/music.ts`）：yrc 精确逐字 或 线性估算，秒制 |
| Web 编码 | `page.tsx` `overlayKaraoke`：当前行 chars → `"起,止,起,止,..."`（毫秒 CSV），跟随「逐字流转」偏好 `floating.wordFlow` |
| 锚点采样 | `useNativeBackground.ts`：锚点用 **getter** 传入，在 **IPC 发送那一刻**取 `currentTime/Date.now()/playbackRate` —— 字段形式会把 `Date.now()` 带进 render（违反纯函数红线）且三个依赖永远对不齐 |
| 推送节流 | 沿用原 `lastRef` 边沿触发：载荷（含 karaoke）没变化不发；`state.karaoke` 已入 deps |
| Plugin | `BackgroundAudioPlugin.overlay`：`karaoke/anchorAudioMs/anchorAt/rate` 四个 extras 逐个判空转发 |
| 渲染 | `SweepLyricView.java`（新）：`TextView` 子类，`onDraw` 里同一行字画两遍 —— 打底 = 字色 40% 透明度（网易云"未唱部分"是亮色减淡版，不是换灰），clipRect 裁到当前扫色横坐标后画亮色第二遍；80ms 一帧自绘 |
| 时钟 | 锚点即"收到即现在"：IPC 排队 <30ms 且换行重新校齐，不做补偿（多一次取时反而多一份误差） |

### 兜底设计（与悬浮窗既有红线一致）

- 时间轴缺失 / 解析失败 / 单字句 → `setKaraokeTimeline` 收空，退回**整行高亮**（即改造前的原样），播放链路毫发无损；
- chars 条数与文本字数不一致（翻译行/emoji 代理对）→ 下标越界时直接放行整句点亮，
  clipRect 天然裁满绝不崩溃；单字句（chars≤1）按整行高亮处理，"扫"无意义；
- 扫色横坐标 = `layoutX(idx, frac)` 单插值（第 idx 字 → 第 idx+1 字按字内进度线性），
  复核时删掉了外层对 next 的第二重插值（frac 双重应用会掺入 frac(1-frac)² 偏差）；
- 一切异常 try/catch 只写日志：扫色是锦上添花，歌词显示与播放是主体。

### 验证

| 关卡 | 结果 |
|---|---|
| `tsc --noEmit` + `eslint`（改动文件） | 0 错误（1 条既有 `<img>` warning 与本轮无关） |
| `gradlew assembleDebug`（JDK 21） | **BUILD SUCCESSFUL**，APK 产出（dexdump 确认 `SweepLyricView` 已入 classes6.dex） |
| 开发环境 e2e（10 项） | **10/10**（karaoke-dev1：播放 6s→10s→41s，零 JS 异常） |
| 生产 `pnpm build` + e2e（10 项，宿主机） | **10/10**（karaoke-prod1：播放 10s→39s，零 JS 异常） |
| 生产容器 e2e（10 项，`docker compose` + 隧道真实链路） | 修复前 **9/10**（React #418 水合失败）→ 修复后 **10/10**（karaoke-prod-final：播放 5s→9s→39s，零 JS 异常）；见第十节 |
| 公网隧道 e2e（手机实际访问的 `https://…cpolar.top`） | **10/10**（karaoke-tunnel-final；顺带揪出并修好 QQ 封面 400，见 10.1） |
| 真机 APK 安装 | **Success**（`adb install -r`，Redmi K40S / Android 14，`192.168.0.194:38409`） |
| 真机开窗/换行/扫色 | **全部实测通过（2026-10-22 上午，设备解锁后）**：① `overlay()` 返回 `ok:true`，logcat「悬浮歌词窗口已挂载」，`dumpsys` 见 `ty=APPLICATION_OVERLAY` 窗口；② 换行：真实链路（网页搜索《我不难过》→播放→开歌词页）下 uiautomator 抓到悬浮窗文本 20→42 秒随进度推进（「陪在你身边」→「我向前走」）；③ 扫色：推 2.5s/字慢速时间轴连拍 9 帧，像素分析**亮色列单调扩张、新增点亮位置严格右移（x 7→183→233→317→515，全程 508px）**——逐字扫色在原生本地时钟驱动下确凿运行；④ 关窗 `ok:true`，全程 pid 不变、crash buffer 干净，无一次崩溃。截图与逐帧数据：`verify/kf1-9.png`、`sweep-edge.py`/`sweep-strict.py` 输出 |

### 顺带记录：Android 构建环境

`JAVA_HOME` 默认指向 JDK 18，而 AGP 要求源发行版 21；本机已有 `D:\JAVA\JDK\jdk-21`，
构建命令须显式 `$env:JAVA_HOME="D:\JAVA\JDK\jdk-21"` 后 `gradlew.bat assembleDebug`。

---

## 十、生产容器链路验收揪出的水合 Bug：React #418（已根治）

### 现象

宿主机 `pnpm build` 的 e2e 10/10，但对**真实给手机供物的链路**
（cpolar 隧道 → 宿主机 `:3001` → Docker 容器 `music-aggregator-app`）跑同一套
e2e，稳定复现 9/10：`Minified React error #418`（SSR 与 hydration 首帧**文本**
不一致），且非偶发 —— 这是比扫色本身更严重的生产问题：每次进首页整树降级重渲。

### 根因

**SSR 进程时区 ≠ 浏览器时区**。容器是 alpine/UTC，浏览器是 +08。
开发机两者同为 +08，所以开发环境和宿主机生产永远测不出来。
三处「render 期直接 `new Date()` 再渲染成文字/种子」的代码在两个时区
落在不同小时甚至不同日期，SSR HTML 与客户端首帧必然错开：

| 位置 | 渲染内容 | 错开条件 |
|---|---|---|
| `ViewPages.tsx` 时段问候 | `new Date().getHours()` 四分支文案 | UTC 与 +08 差 8 小时，几乎全天错开（**主凶**） |
| `RadarAndRoaming.tsx` 每日博客 | `toLocaleDateString` 日期 + 按日种子 | 北京时间 0–8 点错开 |
| `DiscoverExtras.tsx` 风格轮换 | 按日种子 | 同上 |

### 修法：`src/hooks/useLocalTime.ts`（useSyncExternalStore 三件套）

`getServerSnapshot` 返回固定值 → SSR HTML 与 hydration 首帧**恒一致**；
水合完成后 React 自动重读 `getSnapshot` 显示真实本地时间，代价一帧刷新。
注意 React 19 要求 `getSnapshot` 引用稳定（Object.is 判等），日粒度快照
必须带 key 缓存，否则无限重渲。调用点：

- `useLocalHour()` → 时段问候；
- `useLocalDay()` → `{ seed, label }` 同时喂每日博客文案/日期与风格轮换种子。

**纪律**：客户端组件的 render 期禁止裸用 `new Date()` 渲染文本/种子，一律走本 hook。

### 部署链路（验收即验这条真实路径）

```
手机 App → https://92f0a37.r2.cpolar.top（cpolar 隧道, ~/.cpolar/cpolar.yml addr=3001）
        → 宿主机 :3001（Docker HNS 代理, netstat 不可见属正常）
        → 容器 music-aggregator-app（Dockerfile 内构建, restart: always）
```

- 发布 = `docker compose build app && docker compose up -d app`；
  若重建后宿主机 :3001 超时而容器 Ready，是 HNS 端点残留，`docker restart music-aggregator-app` 即愈。
- 容器 e2e 打 `http://localhost:3001`（勿绑 3001 端口，会与 HNS 代理 EADDRINUSE）。
- 验证顺序保持「宿主机 build e2e → 容器重建 → 容器 e2e」= 开发验证 → 生产验收。

### 10.1 隧道 e2e 顺带揪出的第二个环境 Bug：QQ 封面全裂（已修）

公网隧道跑 e2e 时零 JS 异常关卡抓到 4 个 `400`，全部来自
`/_next/image?url=/api/img?u=https://y.gtimg.cn/…`。逐层排查：
`/api/img` 白名单有 `.gtimg.cn` ✓ → 504 说明容器取不到上游 →
真因是容器出网借道的 **`deploy/net-relay.cjs` 白名单漏了 `gtimg.cn` / `qpic.cn`**
（当年注释里就警告过「漏域名 = 图裂」，QQ 图床恰好漏网）。
中继是常驻进程，改完须由 watchdog 拉起新进程才生效。修复后同一封面链路 400→200。

**教训**：`/api/img` 白名单和 `net-relay.cjs` 白名单是两道独立关卡，
加平台/图床时**两处必须同步**，且验证要打到公网隧道而不是 localhost。

### 真机侧进展与边界

- APK（含 SweepLyricView）`adb install -r` = **Success**；WebView 已加载隧道新构建且水合正常。
- 经 WebView 远程调试（page 级 CDP）实测：`BackgroundAudio.canDrawOverlays() → allowed:true`，
  悬浮权限真实可用；锁屏状态下直接调 `overlay()` 被系统以
  「app is in background」拒绝启动服务，属系统后台启动限制，**正常使用时开关在
  前台操作，不受影响**（infoAllowStartForeground 已确认持有 SYSTEM_ALERT_WINDOW 豁免）。
- 目视扫色只差一步：设备锁屏带安全锁，MIUI 禁止 adb 注入解锁，需人工解锁后
  在 App 内开启「桌面歌词」目视确认逐字扫色与换行更新。

---

## 十一、三项对标改造：透明度死角落 / 悬浮窗对标网易云 / 移动端列表行样式（2026-10-22 下午）

用户三连反馈：「悬浮透明度不可调？悬浮窗口没有网易云的好用好看？移动端歌曲列表高度压缩成一行，参考网易云的歌曲展示」。

### 11.1 ①「透明度不可调」的真实根因：UI 死角，不是链路断

逐环核查（滑块 aria-label → `useNativeBackground` payload（`state.alpha` 在 deps 内）→
`OverlayLyricService.render()` 的 `setAlpha` + `applyBackdrop`）全链路本来就是通的。
断点在设置页：「悬浮歌词高级定制」卡片（不透明度/底衬/字号都在里面）的渲染门槛只认
`floatingLyric`（(Android) 开着跨应用歌词时页面浮层自动让位、该项显示为「已关闭」→
整张定制卡片消失 → 透明度入口不可达。**门槛改为 `floatingLyric || floating.overlayLyric`**，
并在开启跨应用时补一条「页面悬浮歌词已自动让位」说明条（`ViewPages.tsx`）。

**排查中踩下的最贵的坑**：验收探针脚本里的 localStorage key 曾被编辑工具污染成
`music-holo-se…s-v1`（省略号 U+2026，肉眼不可辨）——注入的 `overlayLyric:true` 从未命中
真实 key，导致「卡片不可见」的假象，一度让人怀疑状态层。教训：**验证失败的注入，
先证注入本身生效（读回 key），再怀疑被测系统**。用 `verify/probe-localstorage.mjs` 读回 +
字节级对比（`U+2026` vs `U+0074`）后定位，全部探针修复后 9/9。

### 11.2 ② 原生悬浮窗对标网易云桌面歌词（`OverlayLyricService.java`）

网易云实测形态 = 平时只剩一句大字歌词，单击浮现一条 6 键工具条（logo 开 App / 词色 /
字号−/+ / 钉住 / 设置 / 关闭），停留约 5 秒自动收起，双击歌词打开 App。照此实现：

| 行为 | HTML 实现 |
|---|---|
| 控制行默认隐藏 | `toolbarVisible=false` 起步；网页 `controls:true` 仍走旧「常驻」模式（`controlsAlways`），兼容不改设置语义 |
| 单击歌词区 | 浮现/收起工具条（常驻模式下 = 开 App）；任何触摸刷新 5.5s 驻留（`TOOLBAR_DWELL_MS`，实测网易云约 5s） |
| 双击（≤320ms） | 收起工具条 + `openApp()` 拉起 MainActivity |
| 工具条首键 | 应用图标（`ic_notification_music`），命令 `__openapp`，与网易云「logo 开主窗」一致 |
| 主行 | `Typeface.BOLD` 大字号高亮；次行常规字重 + 2dp 顶距弱化 |
| 底衬 | 网页 `bg:2` 推圆角胶囊（既有 `applyBackdrop`，本轮随工具条布局微调） |

### 11.3 ③ 移动端歌曲列表对标网易云行样式

`TrackList.tsx` 移动端行重写：58px 行高、48px 圆角封面、序号列（播放中=动条，前三=红色名次）、
两行文案（第一行 平台徽章+歌名+集数徽章，第二行 歌手 · 专辑），右侧时长 + 常驻 ♥/⋮ 两键
（加入队列/查看歌单移入 ⋮ 行内操作面板，网易云同为溢出式，避免行内按钮墙）。
`PlaylistPanel.tsx` 队列面板行内「加入队列/移除」不再 `opacity-0 group-hover`——触屏没有 hover，
此前在手机上完全不可见；改常驻 + `active:scale-90` 按压反馈。

### 11.4 验收台账（开发 → 生产 → 真机）

| 关卡 | 结果 |
|---|---|
| `tsc --noEmit`（全量改动后两次） | **0 错误** |
| `eslint`（改动文件） | 0 新增（仅既有 4 处债中的 `PlaylistPanel.tsx:47`，改动前后逐字一致，非本轮引入）〔该批全项目 9 处债已于 2026-10-23 全部清零，见第十三节〕 |
| 开发环境 `dev-mobile-ui.mjs` | **9/9**：列表 rows=60 行高=65 有封面/两行文案/序号/仅♥⋮；跨应用开+页面浮层关时定制卡片可见、**不透明度滑块值=55**（注入值贯通到受控组件）；零 JS 异常 |
| 开发环境 e2e 10 项 | **10/10**（修复 PlaylistPanel 后复跑再次 10/10） |
| APK `adb install -r`（含新 Java） | **Success**（`192.168.0.194:37311`） |
| 真机 · 工具条浮现/驻留/收起 | 像素差分（限定窗区）：单击后 **+104,644px** → ≥5.5s 后收起 **−101,989px** → 与基线残差 2,735px（基线自身噪声级）＝ **PASS** |
| 真机 · 双击开 App | 双击前 `mCurrentFocus=com.miui.home…Launcher` → 双击后 **`com.musicholo.app/MainActivity`** |
| 真机 · alpha 整窗淡出 | 固定文本三态窗区亮度：**关=87.19 / a100=74.73 / a20=84.43**，alpha=20 显著回向无窗基线＝淡出真实生效 |
| 真机 · 用户真实路径（设置→歌词→定制卡片→透明度滑块） | WebView CDP 点真滑块（React value setter + input 事件）→ `slider=20`、localStorage `overlayAlpha:20` 持久化；期间原生窗持续随播放更新 |
| 生产 `docker compose build app && up -d app` | 构建/启动正常，宿主机 :3001 = 200 |
| 公网隧道 e2e（手机实际链路） | **10/10**（播放 8s→38s 连续，零 JS 异常） |

诚实边界：`rc-a100 vs rc-a20` 的滑块阶段窗区差分混入了真实歌词换行（10,357px），
**淡出的定量证据来自 11.4 固定文本三态对比**；滑块阶段证明的是「UI 输入 → 持久化 → 推送」
的值传递链，两段合并覆盖用户操作全链路。工具条按钮图标为复用既有矢量图，未新增资源文件。

---

## 十二、悬浮窗设置便利性改造：窗内直改 + 实时回写（2026-10-22 晚）

用户指令「悬浮窗口不方便用户设置？」。病根三条：① 透明度只能回 App 深处调，小窗上够不着；
② 工具条只在轻点时浮现，新用户根本不知道有点按这层（设置入口=不存在）；③ 小窗上改了
东西网页设置不动，两端像两个产品。本轮对症下三味药。

### 12.1 面板透明度滑块（窗内直改）

`OverlayLyricService` 设置面板第三行：`透明度 | SeekBar(80dp) | 读数`。生效模型与整窗一致：
`lineView.alpha = a`、`nextView.alpha = a×0.75`、底衬按 `applyBackdrop(lastWebBg, a)` 重画。
下限 20 与网页 `normalizeFloating` 同值，防"把自己调没"。

**仲裁规则统一**（字号/颜色/透明度同一套，修掉字号的历史死账）：

| 事件 | 行为 |
|---|---|
| 用户在小窗面板操作 | 本地值立刻生效；透明度**只活本会话**（颜色/字号落 prefs） |
| 网页下发的值**变了** | 视为用户在 App 里改了主意 → 本地覆盖清零让位 |
| 开窗后第一帧 | `lastWeb* == -1/null` 守卫：初始赋值不算"网页改主意"，恢复值保住 |

透明度刻意不落 prefs/session-only 的理由与"锁定不恢复"同款：万一 prefs 卡在 20%，
用户在 App 里怎么调都"没反应"时没有第三扇门可救；回写网页才是闭环。

### 12.2 native → web 回写协议（localStorage 单一事实源）

面板改动 → `pushOverlaySetting(k,v)` 防抖 420ms 合并 →
`startService(BackgroundAudioService, ACTION_OVERLAY_SET, "overlaySet:alpha=55,color=cyan")` →
`onStartCommand` 新分支 → `dispatchToWeb(payload)` → plugin `mediaCommand` 事件 →
`page.tsx` 解析 `overlaySet:` → `saveSettings({floating})` → localStorage →
既有防抖推送收敛回原生。幂等性：同值不产生新 payload → 不再推送 → **无回环**
（dev e2e 与隧道 e2e 期间原生窗持续稳定刷新、无重启抖动为证）。

- 键名对齐：原生 `LYRIC_COLOR_KEYS = {white,cyan,crimson,gold,violet,emerald}`，
  色板 hex 与网页 `FLOATING_COLOR_STYLES` solid **一一对齐**（此前原生自造六色，
  小窗选完色回 App 高亮的是另一个色块）；
- `fontSize` 网页侧 clamp 10–40 为原生面板 12–40 的超集，双端统一；
- 双指缩放**不回写**（连续手势噪声大，且字号面板有 A±；保持"面板=设置入口"心智）；
- 撤窗时防抖窗口内的回写直接丢弃（`detach()` removeCallbacks），Context 销毁后
  startService 反而抛异常；下次开窗两端自然收敛。
- `dispatchToWeb` 走静态回调，仅在插件存活（前台服务在跑）时可达，回写按
  best-effort 设计；本地视觉反馈永远即时，失败只记日志。

### 12.3 工具条开窗自动浮现一次

`attach()` 后 400ms `setToolbarVisible(true)`（常驻模式跳过），5.5s 驻留自然收起；
`toolbarAutoShown` 是**会话级**——每次开窗演示一次，看过不再打扰。配合网页设置页
三处新文案（「小窗上点一下出工具条，⚙ 里可直接改配色/字号/透明度；刚开窗会自动演示
一次」「拖完这里会跟着动」），把"能改"这件事告知到用户会看的地方。

### 12.4 真机揪出的三个根因（都是桌面看不到的坑）

| 根因 | 症状 | 修法 |
|---|---|---|
| `setToolbarVisible(false)` 顺手清 `showSettings` | 工具条收起后面板**永远回不来**，与注释"用户是收起不是关掉"直接矛盾 | 收起只藏视图不清状态；回显分支 `showSettings ? VISIBLE : GONE` 恢复原语义 |
| 窗宽由歌词行决定（短句仅 319px≈116dp） | 工具条 6 键(240dp)与面板行**超出部分被裁**：短句歌词下「设置/关闭/透明度滑块」物理不存在 | `root.setMinimumWidth(dp(270))`（实测窗宽 743px），色块 26→24dp+2dp 边距、滑块轨道固定 80dp |
| 单击 SeekBar 轨道**不派发** `onStopTrackingTouch`（AbsSeekBar 零位移不触发 tracking） | "松手才提交"策略下，单击改值本地已变暗但**永远不回写** | `onProgressChanged(fromUser)` 补 500ms 防抖提交兜底 + ACTION_UP 120ms 兜底；拖动场景抬手事件抢先、防抖自动撤销（幂等） |

### 12.5 验收台账（开发 → 生产 → 真机）

| 关卡 | 结果 |
|---|---|
| `tsc --noEmit`（两轮改动并重跑） | **0 错误** |
| `eslint`（page.tsx / FloatingLyricSettings.tsx） | **0 问题**（退出码 0） |
| `gradlew assembleDebug`（JDK 21，三轮） | BUILD SUCCESSFUL（stderr 仅过时 API 提示；pwsh 的 exit 1 为该误报形态） |
| 开发 `dev-mobile-ui.mjs`（扩 3 条文案断言） | **12/12**：滑块值=55 贯通 + 「小窗工具条/点一下出工具条/轻点小窗也会浮现」新文案在位；零 JS 异常 |
| 开发 e2e 10 项 | **10/10**（播放 6s→10s→40s，零 JS 异常） |
| `docker compose build app && up -d app` | 正常，宿主机 :3001 = 200 |
| 公网隧道 e2e（手机真实链路） | **10/10**（播放 4s→8s→37s，零 JS 异常；round-1 复跑 tunnel-r2 再次 10/10） |
| 回写解析链 `probe-overlay-writeback.mjs`（桩桥派发真机同款 `overlaySet:` 载荷） | **开发 8/8 且 公网容器 8/8**：`alpha=55,color=crimson,fontSize=18` 三键全部落 localStorage；`alpha=200→100` / `alpha=-5→20` 钳制与原生 `ALPHA_MIN` 同值；非法色键忽略；无关命令零异常。**收尾三段**：开 `overlayLyric` 后 `overlay()` 推送 `alpha=100` → 派发 `overlaySet:alpha=42` → 推送收敛 `alpha=42`（**P4 网页→原生半段成立**）→ 再派同值**零新推送**（**幂等无回环，形式化证明**）。注：桩桥必须用 `defineProperty` setter 在 `window.Capacitor` 赋值那一刻**同步**打补丁（模块求值与 `isNativePlatform()` 判定在同一段微任务，setInterval 5ms 都会输掉竞态——已两次踩坑） |
| 真机 · P1/P2 开窗自动浮现+李轻点唤回 | `dumpsys` 窗高差分：自动浮现态 h=476 vs 收起态 h=167（**+309px**）；轻点歌词中心唤回 h=476；两轮安装均复现 **通过** |
| 真机 · 最小窗宽修复效果 | 同短句歌词：修复前 `Requested w=319`，修复后 **`w=743`**（270dp），面板/工具条完整进入窗表面 **通过** |
| 真机 · P2 面板三行定向操作 | **PASS（2026-10-22 晚，设备恢复后 5/5）**：色板 `(338,722)` → localStorage `gold→crimson`；A+ `(494,809)` → 字号 `32→34`；SeekBar `(256,871)` → `100→38`。坐标来自 `ov-panel.png` 亮度图实测（盲扫 0.62w 列实测全程压在 A+ 上，字号 5 连击 +2 是定位偏移的铁证；轨道实测 x≈x1+0.25w~0.47w） |
| 真机 · P3 原生→网页回写 | **PASS**：单击 SeekBar 轨道（零位移、无 `onStopTrackingTouch`——12.4 第三根因场景）→ 120ms ACTION_UP 提交 → `overlaySet:` 回写 → **localStorage `overlayAlpha=38`**（∈20~100，非默认非满值）。这就是 `commitAlphaPending` 兜底在真机单击路径上的直接验证 |
| 真机 · P4 网页→原生跟随 | **PASS**：CDP 置回 `overlayAlpha=100` → 推送回原生 → 歌词文本带亮度 **41.3 → 61.9**（+50%，工具条两帧均收起、带区对齐；面板带基线 72.4 混入面板行亮度故不用于比较）。全链 `FADE_MONOTONE PASS (72.4/41.3/41.3/51.7)` |
| 真机 · 回写解析链 `probe-overlay-writeback.mjs`（桩桥） | **开发 8/8 且公网容器 8/8**（见下行）|
| 息屏/锁屏护栏 | 一轮真机失败的根因是 MIUI 600s 息屏（触摸全被吞 + 该机有 PIN）。脚本已固化 `svc power stayon true` + `screen_off_timeout 600000` + 触摸前 `ensureAwake`（检出 `deviceLocked=1` 立刻退出报 KEYGUARD，不再产出误导性 FAIL）；adb 端口免疫改为 `adb devices`→mDNS 自动发现（本轮实测端口两次漂移 37315→42327） |

诚实边界与更正：首轮 `overlay-config-analyze.py` 的 CRIMSON_SWATCH 扫描为 0，是**采集顺序**问题
（`ov-panel.png` 摄于绯红探针之前，当时色板态是 gold），不是色块缺失。改用探针之后的
`ov-drag-mid / ov-drag-end` 帧、限定色板行 y 带重扫：**绯红 #FF0844 命中 275 / 2754 px，
bbox x335-394（正是第 3 个色块中心 340 附近）＝ CRIMSON_SWATCH PASS** —— 色板回写在
像素层面同步成立。`TEXT_FROZEN_CHECK` 的 WARN 同理混入工具条收起的整块差分，
**淡出/回升的定量证据以对齐的歌词文本带为准：41.3 → 61.9（alpha 38→100，+50%）**。
另：面板「锁定」键**刻意不回写网页**（会话级，理由见 12.1 与 `attach()` 注释 —— 若 prefs
卡在锁定态，穿透触摸会让小窗自己再也点不开，等于自断退路），跨会话持久化由 App 设置负责。
真机脚本与像素工具：`overlay-config-device.mjs`、`probe-overlay-writeback.mjs`、`overlay-config-analyze.py`、`overlay-panel-probe.py`、`overlay-palette-scan.py`。
验证结束后已清理注入物：删除 `holo_overlay_pos.xml` 的 `showSettings=true` 校准预置、
恢复 `svc power stayon false`，设备回到用户真实状态。

## 十三、存量 lint 债清零（2026-10-23）

多次验收台账里反复出现的「既有 4 处债」正式清偿。全项目 `npx eslint "src/**/*.{ts,tsx}"`
基线为 **9 problems（4 errors + 5 warnings）**，本轮全部修至 **0 problems（exit 0）**，
未使用任何一刀切 ignore。

### 13.1 逐处处置

| 位置 | 规则 | 处置 |
|---|---|---|
| `SoundSpace3D.tsx:50` | 无效 disable 指令 | 直接删除（`--fix` 级） |
| `SoundSpace3D.tsx:58` | `set-state-in-effect` | 成功分支的 `setFallback(false)` 本就是同值空转（初值 false），删除；catch 分支 `queueMicrotask(() => setFallback(true))`——WebGL 初始化失败是外部系统事实，setState 挪进微任务不级联本次 commit，占位渐变下一帧就位。**不能**改 useState 惰性初值做能力探测：server/client 探测结果不一致会水合 mismatch（本项目被 React #418 咬过的红线） |
| `AuditionBench.tsx:64` | `set-state-in-effect` | 开合重置改**渲染期状态调整**模式（与 `HoloImage.tsx` 的 prevSrc 同款、React 官方推荐）：`prevOpen !== isOpen` 边沿上同步 setState，行为等价且消除 effect 多触发 |
| `SourceHubDrawer.tsx:171` | `set-state-in-effect` | 同上，key=`开合状态+激活源 id` 边沿。**行为改进**：开着抽屉仅 `sources` 引用变化（各写操作后 `loadSources()` 刷新列表）不再重置编辑器中间态——旧实现每次保存/删除/测速后编辑器都被默默还原，这是边沿化顺带修掉的过度触发 |
| `PlaylistPanel.tsx:47` | `set-state-in-effect` | `load` 改 Promise 风格（setState 全进 `.then/.catch`），与 `CommentsPanel` 同范式；effect 同步段只发起请求 |
| `useNativeBackground.ts:480` | `exhaustive-deps`（缺 `state.liked`） | **这不是纯 lint，是真实 bug**：点赞状态不在同步 payload 里，暂停态下点红心，系统通知栏的红心永远停在旧值。修复= payload 末尾追加 `\|${state.liked ?? false}`（**追加在末位**，`split("|")[3]` 仍是 playing——索引敏感的换歌/状态迁移判定不受扰动）+ `isStateChange` 同时比较点赞迁移 + deps 补 `state.liked` |
| `ViewPages.tsx:195`、`NeteaseHeader.tsx:421/450` | `@next/next/no-img-element` | 三处定向 `eslint-disable-next-line` + 理由注释：动态外链/base64 头像非 LCP 元素，next/image 优化器不吃 data URL、平台 CDN 外链走 `/api/img` 白名单代理又不适用（那是 HoloImage 给封面用的）——与 `CommentsPanel.tsx:93` 既有先例完全一致 |

### 13.2 验收台账（开发 → 生产 → 隧道）

| 关卡 | 结果 |
|---|---|
| `npx eslint "src/**/*.{ts,tsx}"`（全项目） | **0 problems，exit 0** —— 基线 9 problems 清零 |
| `npx tsc --noEmit` | **0 错误** |
| 开发 `dev-mobile-ui.mjs` | **12/12**（含小窗设置面板滑块/文案断言，改动的 hook 未伤及浮层链路） |
| 开发 e2e 10 项 | **10/10**（播放 4s→9s→40s 连续，零 JS 异常） |
| `docker compose build app && up -d app` | 正常，宿主机 :3001 = 200 |
| 公网隧道 e2e（手机真实链路） | **10/10**（播放 3s→7s→37s 连续，零 JS 异常） |
| 抽屉行为探针 `probe-drawer-audit.mjs`（本轮新增，e2e 十项不覆盖两抽屉） | **开发 11/11 且 公网容器 11/11**：源库抽屉打开编辑器就位（37958 字符）、可写中间态、试听台开→默认平台就位→关→重开边沿重置正常、零 JS 异常 |

诚实边界：探针的 A3「切换选中脚本编辑器跟随」在 dev 环境仅有一个内置脚本（`few-edit:0`），
切换动作无从触发，该条记为**环境受限跳过**而非验证通过——边沿化后 selectScript 的手动调用路径
（列表「编辑/查看源码」按钮，`SourceHubDrawer.tsx:646/666`）仍由渲染期块之外的原路径直调，
逻辑未改动，仅缺一个多脚本环境的实机确认。
探针脚本经 `page.evaluate` 内直接 DOM click（Playwright 动作性点击会被抽屉遮罩拦截，属测试工具限制，非应用缺陷）。

## 十四、事故语义钉进单元测试（2026-10-23）

第十三节清掉的是 lint 能表达的债；这一节处理 **lint 表达不了的债**——三段真机事故换来的
决策逻辑此前只活在注释和验收台账里，任何一次「顺手重构」都可能把它们静默磨掉。
按仓内先例（`mediaSeek.ts` + `mediaSeek.test.mjs`，11 项）继续把纯决策抽成零依赖模块并补单测。

### 14.1 抽出的三块纯逻辑

| 新模块 | 抽自 | 钉住的事故语义 |
|---|---|---|
| `src/lib/mediaSync.ts` | `useNativeBackground.ts` 通知同步 effect | ① 播放↔暂停、点赞↔取消属**状态机迁移，必须绕开 1.2s 节流**（暂停被吃进节流窗 → 「已暂停」永远传不到原生，通知栏进度外推飞掉）；② 载荷 `\|` 分隔**索引敏感**，liked 只准追加末位，旧 5 段载荷不得把 duration 误读成 liked |
| `src/lib/overlayWriteback.ts` | `page.tsx` 的 `overlaySet:` 内联块 | **两端钳位同宽**：alpha 20~100（原生 ALPHA_MIN 同值）、fontSize 10~40、色键白名单；`lock` 键刻意不回写（12.1 的自断退路论证）；无效键 → null（= 不保存 = 幂等前提） |
| `deploy/tests/harness.mjs` | 复制三份的 check/finish | 测试骨架去重 |

effect 侧改为显式字段快照 + 调用纯函数；`state` 整体不进依赖数组（否则每次渲染重跑同步），
抽离过程中该点被 exhaustive-deps 当场逮住并以快照方式合规解决。

### 14.2 验收台账（开发 → 生产 → 隧道）

| 关卡 | 结果 |
|---|---|
| `npm test`（三包聚合，`&&` 串联任一失败即红） | **34/34**：mediaSeek 11 + mediaSync 11 + overlayWriteback 12 |
| `npx eslint "src/**/*.{ts,tsx}"` | **0 problems，exit 0**（第十三节基线保持） |
| `npx tsc --noEmit` | **0 错误** |
| 开发 `dev-mobile-ui.mjs` | **12/12** |
| 桩桥回写 `probe-overlay-writeback.mjs` | **开发 8/8 且公网容器 8/8**——重构语义等价的直接证据（解析/钳位/幂等三段全保留） |
| 开发 e2e 10 项 | **10/10**（播放 6s→10s→41s，零 JS 异常） |
| `docker compose build app && up -d app` | 正常，宿主机 :3001 = 200 |
| 公网隧道 e2e（手机真实链路） | **10/10**（播放 4s→8s→38s，零 JS 异常） |

配套改动：`tsconfig.json` 开 `allowImportingTsExtensions`（ts 侧唯一消费者走 Next 打包，
`.ts` 后缀仅测试直跑需要，`noEmit` 下零代价）；`mediaSync.ts` 的 `decideMediaSync` 把
时间注入做成参数，测试无需假定时器。

诚实边界：`mediaSync` 单测钉的是**决策函数**本身；effect 里「决策→执行」的接线
（start/update 分支、`ok:false` 回滚标记）仍靠真机台账与桩桥覆盖，未做 React 级测试
（零依赖前提不引 React 测试运行时，与 mediaSeek 先例同一取舍）。

## 十五、生产上线前全维度诊断（2026-10-23）

上线前最后一次查漏补缺：安全/配置、API 全路由、UI 功能矩阵、容器韧性、原生侧五个维度全查，
完整证据链见同目录 **《生产上线前诊断核查汇总.md》**。此处只记台账结论：

| 维度 | 结果 |
|---|---|
| 静态门槛 | eslint **0** / tsc **0** / 单测 **44/44**（新增 rateLimit 10 项） |
| 安全与配置 | 镜像无 .env、非 root、DB 端口未发布、SQL 全参数化、img/proxy 双 SSRF 拒绝、默认管理口令已改（实机 401 闭环）、RCE 闸门 customCode 无令牌 401 |
| API 全路由冒烟（`verify/api-smoke.mjs`，只读+鉴权负向，零写入） | **生产 26/26 且 隧道 26/26** |
| UI 功能矩阵（`verify/ui-matrix.mjs`：收藏/队列/定时关闭/seek/设置持久化） | **dev 10/10 且 生产 10/10**，测试账号即建即销零残留 |
| 容器韧性 | restart 后 Ready 366ms、`docker ps` **(healthy)**（新增 app healthcheck）、DB 8 表 17 索引 |
| 原生侧 | 已装 APK(21:01) 晚于原生末改(19:52)，本轮 web-only **无需重装** |

本轮修复 4 项（详见汇总第六节）：①应用级错误边界 `error.tsx`（此前整站零 boundary，公网会裸曝 Next 红屏堆栈）；②compose `app` healthcheck；③未登录点心形退化成「未知错误」→ 现在 toast「需要登录」+ 自动拉起登录弹窗（UI 矩阵实测带回的缺陷，探针 `probe-unfav-login.mjs` dev/生产/隧道 5/5）；④`/api/auth` 登录防爆破限流（scrypt 昂贵运算此前无限流，IP 15min/20 次、失败才计数，实弹 429@21）。

方法沉淀：UI 矩阵断言全部用可访问性属性（aria-label/aria-pressed/aria-checked/aria-valuenow）+ localStorage 三方对账，比像素截图稳定一个数量级；写接口一律只做 401 负向断言不碰真实数据；新逻辑（rateLimit record=false）先补单测再实弹。

## 十六、前端四层错误隔离（2026-10-23 下午）

采纳"单页崩溃不白屏"的分层隔离思想（原始表述是 Vue 语境，逐项映射到 Next App Router 落地），
完整设计与诚实边界见《生产上线前诊断核查汇总.md》第六B节。台账：

| 层 | 落点 | 关键语义 |
|---|---|---|
| L1 全局 | `GlobalErrorBootstrap`（根 layout）+ `errorTracker` 账本 | window error/unhandledrejection 全入账：去重计数、50 条有界、reporter 异常隔离；`window.__ERROR_TRACKER__` 预留 Sentry 接入（record/snapshot/registerReporter） |
| L1 根级 | `global-error.tsx` | root layout 崩溃的最后兜底，零内部依赖全内联样式 |
| L2 区域 | `HoloErrorBoundary` | 全息/星系/轮播球 3D = decorative（崩了静默消失，CSS SceneCoreVisual 兜形态）；评论区 = 降级卡片（三分类提示 + 局部重试），音乐全程不停 |
| L3 分片 | `chunkLoad.ts` | chunk 失败 + 在线 → 重载一次；离线不重载；60s 防重载死循环（sessionStorage 按路径隔离） |
| L4 分类 | `errorClassify.ts` + `toAppError` | timeout/network/auth/chunk/render 纯函数归类；UNKNOWN 中文原文直显，系统性消灭「未知错误」 |

验收：`errorIsolation.test.mjs` **39/39**（总盘 83/83）；L1 浏览器探针 6/6（dev/:3001/隧道三环境）；
L3 探针 :3001 **4/4**（拦截 static js 打 500：恰好重载一次 + 二次失败不再重载）；
套边界后 e2e dev/隧道 10/10、移动端 12/12、登录引导 5/5、API 冒烟 26/26 —— 全部零回归。
