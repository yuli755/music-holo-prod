# 歌词舞台「场景总纲」重构方案（v1 · 原型待验收）

> 配套原型：`design/lyric-stage-scene-prototype.html`（独立 HTML，双击打开，不依赖项目）
> 本文档是验收通过后的**实施清单**。未验收前不改动任何 `src/` 文件。

---

## 1. 要解决的问题

上一轮改造的错误：把「歌词场景」做成了**小范围氛围层**（只叠一层粒子/背景贴片），而真正该被管理的
「全屏背景层 + 左侧视觉模式」仍是两个独立维度（`lyricScene` + `stageVisualMode`），导致：

1. 用户说"改背景"，实际牵扯两个配置维度，改哪个都只Half对；
2. 场景层、`SoundSpace3D`、光锥/扫描线/地面辉光、3D 可视化**四层同时常驻**，听歌时白白消耗 GPU/电池；
3. 效果上"贴纸感"严重——氛围层浮在旧布局上面，而不是一体化的舞台视觉。

## 2. 设计契约：一个场景 = 整面舞台

| Scene 承载 | 内容 | 来源 |
|---|---|---|
| 背景基调 | 渐变/纹理/星点等，**每场景 1 层静态背景**（:before/:after 装饰最多 2 个伪元素） | 各场景定义 |
| 左视觉实体 | 左栏的主视觉（全息核/星河/黑胶/封面卡/无……） | 继承旧 stageVisualMode 四种 + 新增 |
| 歌词文字性格 | 字体、字距、字重、强调（沿用现有 LYRIC_FORMS 的成果，不丢弃） | 现有 lyricScene.ts 的 FORMS |
| 配色 | 主色/辅色/辉光，驱动歌词染色、进度条、播放键、徽标 | 各场景 palette |
| 动效档位 | 静 / 微 / 动 三档，全局开关 + 每场景声明自己的动效上限 | 统一 |

**旧配置迁移**（首次加载自动完成，不弹提示）：

```
stageVisualMode: holo    → stageScene: "holo"
stageVisualMode: galaxy  → stageScene: "galaxy"
stageVisualMode: vinyl   → stageScene: "vinyl"
stageVisualMode: minimal → stageScene: "gallery"
stageVisualMode: pure    → stageScene: "pure"
lyricScene(氛围包) → 并入场景库成为完整场景；"自动"语义保留
（lyricSceneColor / lyricSceneForm / stageLyricWave 并入场景内声明，不再单列）
```

## 3. 首发场景清单（原型中的 8 个 chip）

| id | 名称 | 背景 | 左视觉 | 动效源上限 |
|---|---|---|---|---|
| auto | 智能自动 | 按曲名/歌手解析 | 同解析结果 | — |
| holo | 全息声核 | 深空 + 微网格 | 全息投影核（光锥/底座并入） | 1（核呼吸） |
| galaxy | 星河云海 | 星云渐变 + 星点 | CSS 星河漩涡（WebGL 仅此场景可选） | 1（漩涡旋转） |
| vinyl | 黑胶岁月 | 暖黑聚光 | 黑胶唱片 + 唱针 | 1（唱片旋转） |
| gallery | 极简画廊 | 素净深灰 | 封面卡 | 1（悬浮微动） |
| pure | 纯歌词 | 近黑 + 焦点微光 | 无（单栏居中） | 0 |
| sea | 落日海岸（新） | 日落海平线 | 落日光斑 + 波光 | 1（光斑呼吸） |
| neon | 都市霓虹（新） | 午夜 + 霓虹光晕 | 霓虹灯牌封面 | 1（灯牌闪烁） |

之后可按同一契约继续扩展场景，但**每个场景必须申报动效预算**。

## 4. 性能预算（硬规则）

1. **播放中**：整页最多 1 个连续动效源（rAF 或 CSS 循环动画），3D/WebGL 只有 holo、galaxy
   两个场景允许，且是唯一动效源；`SoundSpace3D` 不再默认常驻。
2. **暂停时**：零动画、零 rAF（`animation-play-state: paused`），背景全部静态。
3. **静档**（用户选"静"或系统 `prefers-reduced-motion`）：杀掉所有循环动画，只保留切换瞬间的过渡。
4. 图层预算：全屏背景 1 + 左视觉 1 + 歌词 1 + 顶底栏 = 合成层 ≤ 6；旧方案的常驻仪式层全部随场景收敛。
5. 歌词染色（LyricFlowText）维持现有 20fps 节流，不在本方案内加量。

## 5. 代码改动计划（验收通过后执行）

| 文件 | 改动 |
|---|---|
| `src/lib/settings.ts` | ✅ 新增 `stageScene` + `motionTier`；旧 `stageVisualMode`/`lyricScene` 已删除（含 normalize 迁移映射：holo→orbit, galaxy→nebula, vinyl→tape, minimal→dusk, pure→pure） |
| `src/lib/lyricScene.ts` | ✅ 新增 `StageTotal {prop, motion}` 总纲表 `STAGE_TOTAL` + `stageTotalOf()`；17+1 场景库新增 minimal 组（pure 纯歌词）；`sceneStyleVars()` 输出舞台 CSS 变量 |
| `src/components/netease/LyricStage.tsx` | ✅ 删除 `StageVisualMode` 五分支与常驻光锥/扫描线/辉光层、`SoundSpace3D` 常驻；改为 `prop` 分支（holo/galaxy 用 WebGL 且仅 motion 有效档挂载、vinyl 唱片、gallery 封面卡、none 单栏）+ `data-anim` 三档门控 |
| `src/components/netease/LyricScene.tsx` | ✅ **保留**（非退役）：悬浮卡片 / 画中画小窗仍以 lite 模式消费场景层；全屏舞台背景层也由它渲染（`stageScene` 驱动）。原方案"退役"表述有误，更正 |
| `src/components/features/ViewPages.tsx` | ✅ 设置中心合并"舞台形态 + 场景"两个选择器为**场景墙**（SCENE_LIBRARY_GROUPS 分组，胶囊带色板），加"动档/微档/静档"三档 IconChip |
| `src/components/netease/FloatingLyric*.tsx` | ✅ 悬浮歌词读取 `stageScene` 场景配色（lite 模式），不受左视觉影响 |
| 不改动 | ✅ 歌词解析（lrcParser）、播放内核（usePlayer）、评论/队列/海报逻辑 |

**实施补充（v1 落地时新增）**：

- `src/app/globals.css` 追加 `.stage-prop-root[data-anim="lite|off"]` 门控：lite 循环动画周期 ×2，off 与 `prefers-reduced-motion` 强制 `animation: none`。
- `src/components/dev/StageProbe.tsx` + `/?stageprobe=<id|list>` / `/?stage=1`（及 `?view=settings&section=playback`）：仅开发校验用直通入口，用于无头浏览器核验场景总纲 DOM 与截图，不影响生产路径。
- 验证：`tsc --noEmit` 0 错误；eslint 触碰文件 0 错误；dev 环境 URL 探针确认 orbit→holo、nebula→galaxy、tape→vinyl、dusk→gallery、pure→none(motion 0)、auto→orbit 全部按总纲表渲染。

**交付方式**：单分支单提交，验收不满意可直接 revert，不污染历史。

## 6. 验收点（请在原型里逐条确认）

1. 切换右侧任一场景 → 背景、左视觉、歌词字体/配色**一次性换装**（总纲成立）；
2. 「智能自动」点击后能显示"解析为 XX"且实际画面一体切换；
3. 「静/微/动」三档：静档下所有循环动画停止；暂停(空格)下全部静止；
4. 黑胶唱片点击可切换播放（保留旧交互）；「纯歌词」无左视觉、单栏居中；
5. 每个场景下方标注的"动效预算/合成层"数字是否可接受。
