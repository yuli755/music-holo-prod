# 深色模式实施计划

日期：2026-12-06
状态：**已完成并接入开关**（默认「跟随系统」，用户可在设置里锁定浅色 / 深色）

---

## 一、为什么不是「加个 dark: 类就完事」

组件里的颜色是**字面色值**，不是语义令牌：

```tsx
<span className="text-[#9a9dab] bg-white border-[#f0f1f5]">
```

这类写法在 Tailwind 里无法被主题覆盖 —— `dark:` 变体只能选中你显式写出的类。
全仓库现有 **1000 处字面色值，分布在 45 个文件**，直接打开
`prefers-color-scheme: dark` 会得到「列表黑了、顶栏还白着」的界面，比没有深色更糟。

所以顺序必须是：**先收敛令牌 → 再覆盖暗色 → 最后开开关**。

---

## 二、语义令牌（已建立在 `globals.css` 的 `:root`）

| 令牌 | 亮色 | 暗色 | 用途 |
|---|---|---|---|
| `--holo-surface` | `#ffffff` | `#1b1f31` | 卡片 / 列表行底色 |
| `--holo-surface-sunken` | `#fafbff` | `#161a2a` | 表头、表尾、次级区块 |
| `--holo-surface-hover` | `#f6f7fb` | `#232840` | 悬停行 |
| `--holo-surface-active` | `#fff5f6` | `#2a1c26` | 正在播放的行 |
| `--holo-border` | `#edf0f5` | `#2b3149` | 区块边框 |
| `--holo-divider` | `#f0f1f5` | `#262c44` | 行分隔线 |
| `--holo-text-strong` | `#222536` | `#eef0f8` | 主文案（歌名） |
| `--holo-text-muted` | `#6b7085` | `#a9adc0` | 次要文案（歌手 / 时长） |
| `--holo-text-subtle` | `#8d91a2` | `#7b8199` | 占位、空态图标 |

暗色取值的三条依据：

1. **不用纯黑**：OLED 滚动有拖影，且卡片与页面无法分层。
2. **主色提亮一档**：`#c20c0c` 在 `#1b1f31` 上只有 **2.2:1**，改用 `#ff5f6d`（6.87:1）。
3. **次要文字用 `#a9adc0`**：深底上 7.50:1，比亮色下的 `#6b7085` 更亮 —— 深底上低对比度更刺眼。

---

## 三、转换进度

| 批次 | 文件 | 字面色值 | 状态 |
|---|---|---|---|
| 0 | `TrackList.tsx` | 9 → 0 | ✅ 已完成（范例） |
| 1 | 主壳层：`page.tsx`、`NeteaseHeader.tsx`、`PlayerBar.tsx`、`MobileBottomNav.tsx` | 112 → 0 | ✅ 已完成 |
| 2 | 列表与卡片：`ui/index.tsx`、`PlaylistSquare.tsx`、`ArtistSquare.tsx`、`StyleSquare.tsx`、`ChartTabs.tsx`、`ChannelQuickNav.tsx`、`PersonalizedRecs.tsx`、`DiscoverExtras.tsx` | 约 190 → 0 | ✅ 已完成 |
| 3 | 设置与弹层：`ViewPages.tsx`、`SourceHubDrawer.tsx`、`QualitySourceSheet.tsx`、`FloatingLyricSettings.tsx`、`HoloThemeSwitch.tsx` | 349 → 0 | ✅ 已完成 |
| 4 | 其余 29 个文件：`AuditionBench`、`ResolveDiagnosticsModal`、`PlaylistPanel`、`TrackActionSheet`、`QueueDrawer`、`AuthModal`、`RadarAndRoaming`、`PlatformTabs`、`Dropdown`、`PagerBar` 等 | 310 → 0 | ✅ 已完成 |

当前总量：**0 处字面色值 / 0 个文件**、`bg-white` 5 处（全是「彩色底上的白点」：
eq 频谱条、滑块圆点、勾选圆点）。

剩下的 34 处非零颜色全部进了测试白名单，逐条写明理由 ——
它们都是「本来就永远深色」的沉浸场景：歌词舞台、桌面歌词悬浮窗、
歌词海报、代码编辑器、左滑动作条、评论表情固定色板。

### 批次 2-3 新增的三条经验

3. **`bg-white` 和 `from-white/to-white` 是隐蔽的第二类漏转**。
   它们不匹配 `bg-[#...]` 正则，但效果一样：深色下列表黑了、卡片还白着。
   测试已加第二条棘轮专门数 `bg-white`。

4. **品牌浅底 `color-mix(..., white)` 在深色下会变成浅紫药丸**。
   已收敛到 `--holo-tint-5/7/8/9/10/12` 六个令牌：亮色仍是「红混白」，
   深色改为「红混透明」，色相不变但不提亮底色。

5. **状态色（rose/amber/emerald/sky）集中覆盖，不逐文件加 `dark:`**。
   这四类语义色约 80 处，在 `globals.css` 里用
   `:root[data-holo-scheme="dark"] .bg-rose-50 { ... }` 统一改写，
   一处维护、行为一致；逐文件加变体既冗长又容易漏。

### 批次 1 的两条经验（后续批次照做）

1. **坐在品牌渐变或白色药丸上的颜色不要转换**。`NeteaseHeader` 的搜索图标
   `#9a6370` 与登录按钮 `#ad101c` 都在「始终保持白色」的药丸里，
   改成语义令牌会变成「深底深红字」。这类已进测试白名单，每条附理由。
2. **tint 类提示条用 `dark:` 成对写，不强行塞进九个令牌**。
   页面上三条状态条（缓存、降级、离线）的浅色 tint 底没有对应的语义槽位，
   用 `dark:bg-rose-500/12 dark:text-rose-200` 这类成对变体更准确。
   `globals.css` 已把 `dark:` 变体绑定到 `[data-holo-scheme="dark"]`。

`darkMode.test.mjs` 是**棘轮**：字面色值总数只能减少。任何人新增字面色值都会让测试失败，
从而强制新代码写令牌。

---

## 四、每个批次的做法

1. 把该批文件里的字面色值映射到上表的九个令牌；
2. 跑 `node --experimental-strip-types --no-warnings operations-deployment/deploy/tests/darkMode.test.mjs`，
   棘轮基线手动下调到新总数（在测试文件顶部的 `BASELINE` 常量）；
3. 用 `?scheme=dark` 逐屏截图为证，确认没有「黑底白块」；
4. 该批次最后一行才允许动 `BASELINE`。

> 关键约束：**在第四节全部完成之前，不得添加 `prefers-color-scheme: dark`。**
> 测试里有一条断言专门守这个。

---

## 五、开关（已接入）

三处一起工作，缺一不可：

| 位置 | 作用 |
|---|---|
| `settings.ts` 的 `colorScheme: "system" \| "light" \| "dark"` | 用户选择，写入 `music-holo-settings-v1`；非法值归一化为 `system` |
| `layout.tsx` 的内联脚本（`COLOR_SCHEME_BOOTSTRAP`） | 在样式表 paint 之前把 `data-holo-scheme` 写好，**避免深色用户看到一次白闪** |
| `ColorSchemeSync` 组件 | 设置变化即时生效；`system` 时监听 `prefers-color-scheme` 变化 |

设置页「外观」里的三态分段控件（跟随系统 / 浅色 / 深色）在
`ViewPages.tsx` 的 `HoloThemeSwitch` 下方，与「主题配色」并列 ——
配色决定色相、明暗决定底色深浅，两者可自由组合。

### 保留 `?scheme=` 的理由

它是截图与回归的验收入口：不带它就无法在一台默认浅色的机器上拍出深色界面。
优先级高于用户设置（运行时与首屏脚本都先看它），否则截图会被色卡里的浅色偏好覆盖。
正常使用不带这个参数，完全无影响。

---

## 六、验收

两条命令，职责不同：

| 命令 | 覆盖 | 是否需要 dev server |
|---|---|---|
| `npm test`（内含 `darkMode.test.mjs`，26 项） | 字面色值棘轮、令牌对比度、三个主题色在深色下达标、主题两处定义一致、开关接线 | 否 |
| `npm run verify:dark` | 四个主视图 + 两个弹层（歌曲操作面板、队列抽屉）逐一扫描「大面积浅底」与「文字对比度 <3:1」，自动合成半透明层、解析 oklab/color(srgb) | 是（需先 `npm run dev -p 3211`） |
| `npm run verify:keyboard` | 桌面列表行的键盘可达性：行回车播放、行内按钮的回车/空格不误触播放、全局空格快捷键仍生效 | 是 |

当前结果：`darkMode.test.mjs` 26/26，`verify:dark` 合计 0 问题。

审计脚本会排除「品牌区里的白色控件」（顶栏搜索药丸、登录按钮、轮播立即播放）——
它们坐在高饱和渐变上，白色才看得清，属于刻意保留。

---

## 七、本轮修掉的四类真实缺陷

| # | 缺陷 | 根因 | 修法 |
|---|---|---|---|
| 1 | 主题色在深色下只有 1.29:1 | `page.tsx` 用内联 `style` 写死 `--holo-red`，遮蔽了 `:root[data-holo-scheme="dark"]` 的提亮值 | 拆成 `--holo-red-base` + `--holo-red` 两层；深色从 base 混 55% 白 |
| 2 | 平台色当文字色时对比不足 | `platforms.ts` 只有原色，没有深色变体 | 新增 `cssColor`（走 CSS 变量）；`ChartTabs` 的十六进制拼接改 `color-mix` |
| 3 | 半透明白板在深色下发白 | `bg-white/70`~`/95` 不匹配 `bg-[#...]` 棘轮 | 全部改语义表面并保留原透明度 |
| 4 | 空态提示文字 2.98:1 | 深色 `--holo-text-subtle` 取的是「装饰级」灰 | 提到 `#8b91a8`，三种深底上均 ≥4.6 |
| 5 | 选中文字在深色下消失（1.36:1） | `::selection` 只有一套浅色取值：红底 `rgba(194,12,12,.18)` 叠在 `#1b1f31` 上配 `#771015` | 深色单独覆盖为「提亮主题色 35% + 正文色」；三个主题复算 6.75~8.08:1 |

第 1 条是最隐蔽的：字面色值全清零、令牌全接上之后，界面看起来「基本对」，
但主题色仍是亮色值 —— 只有逐视图跑对比度审计才会暴露。

---

## 八、已知不做

| 项 | 理由 |
|---|---|
| 深色下的歌词舞台 | `LyricStage` 本来就是深色场景，不受主题影响 |
| 深色下的封面图自动降亮度 | 已落地（2026-12-06）：`.holo-cover > img` 统一 `brightness(.86)`，只压图片不压占位渐变，`darkMode.test.mjs` 棘轮锁定 |
| 主题三色（绯红 / 棱镜 / 极光）与明暗的组合矩阵 | 已实测「极光 + 深色」可用；其余组合共享同一套令牌，无额外风险 |
