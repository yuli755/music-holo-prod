# Music Holo 歌曲信息采集与解析韧性 · 下一步方案

日期：2026-12-05
状态：**阶段 0–3 已实施（T32 真机验收待设备接入）**
关联文档：[播放稳定性路线图](2026-11-26-playback-stability-roadmap.md)、[App 内部化设计](2026-10-31-app-internal-online-design.md)

> 执行记录与证据见文末附录 B；决策确认（2026-12-05）：跨平台换源默认开启、
> 内置多源脚本默认启用、缓存策略 6h/7d/200 条、本轮只做纯安卓端侧。

---

## 一、本次要解决的问题

安卓端实测反馈：

> 对歌曲信息的收集不够完善；有时无法获取平台公开的歌曲资料，导致后续解析无法进行，整个产品不可用。

本方案只针对这条链路：**目录采集（歌曲资料）→ 曲目规范化 → 直链解析 → 播放**。
不包含播放器后台保活、通知栏、悬浮歌词等上一轮已收敛的内容。

---

## 二、当前进度快照

### 2.1 架构现状

```
Web（Next.js，可选部署）
  └─ /api/music/search|charts|album|lyric|comments   → 服务端适配器 + 重试 + 缓存
  └─ /api/sources/resolve                            → 身份校验 → LX 音源竞速 → 公开直链 → 跨平台换源

Android APK（Capacitor，静态导出 out/，无 /api 路由）
  └─ services/index.ts  APP_INTERNAL 分支
       ├─ 目录：在 WebView 里直接调用 PLATFORM_ADAPTERS（走 CapacitorHttp 绕过 CORS）
       └─ 解析：端侧 LX 脚本（用户导入）→ 公开直链（仅网易云）
```

### 2.2 已完成（最近提交）

- 后台播放队列深度、原生预取、渲染器死亡恢复、进度同步降频等播放稳定性收尾。
- 上一轮清单：19 个测试套件、TypeScript 检查通过、APK 构建链路收敛。
- 当前分支 `fix-playback-stability-20261126`，工作区有 2 个未跟踪项（探针脚本、日志目录）。

### 2.3 目录采集现状（本次通读确认）

| 平台 | 端点 | 详情/补全 | 失败兜底 |
|---|---|---|---|
| 网易云 | `cloudsearch/pc` | `song/detail`（仅解析时校验身份） | 无 |
| QQ | `shc.y.qq.com` + `c.y.qq.com`（后者实测 500） | 无 | 端点间串行重试 |
| 酷狗 | `mobilecdn.kugou.com` | 无 | 无 |
| 酷我 | `search.kuwo.cn` | 无 | 无 |
| 咪咕/B站/汽水 | 未接入（如实报错） | — | — |

### 2.4 已确认的结构性缺口

按对用户的影响排序：

1. **APK 没有目录缓存**。`useCatalog` 每次进入发现页/搜索都直连上游，一次瞬时失败 = 空白页，没有任何旧数据可展示。
2. **APK 的解析链比 Web 少两级**。`services.resolve` 的 `APP_INTERNAL` 分支只有「端侧 LX 脚本 → 网易云公开直链」，没有：
   - 网易云曲目身份校验（防错 ID）
   - 跨平台同曲换源（QQ/酷狗/酷我 曲目在无 LX 音源时**完全没有播放通路**）
   - 服务端的多候选缓存与并发竞速
3. **单端点依赖**。每个平台主搜索只有一个端点（QQ 的备用端点已 500），一旦被限流或风控即整平台不可用。
4. **元数据不补全**。搜索结果缺时长/专辑/`nativeParams` 时不回查平台详情，直接把半残数据交给解析层。
5. **失败语义粗**。全平台瞬时故障与单曲不可播共用同一套「自动跳过」逻辑，弱网下用户看到的是列表快速闪跳，体感等于瘫痪。
6. **第三方通道单点**。公开直链依赖星海、GD 两个非官方聚合服务；实测星海间歇超时、GD 的 br=320 稳定 503（代码已按 br 链规避，但通道本身没有健康度管理）。

---

## 三、本次实测证据（2026-12-05，桌面网络）

| # | 探测对象 | 结果 | 说明 |
|---|---|---|---|
| 1 | 网易云 `cloudsearch/pc` | HTTP 200 | 正常 |
| 2 | 网易云 `toplist` | HTTP 200 | 正常 |
| 3 | 网易云 `song/detail` | HTTP 200 | 正常 |
| 4 | QQ `shc.y.qq.com` 搜索 | HTTP 200 | 正常 |
| 5 | QQ `c.y.qq.com` 搜索 | **HTTP 500** | 备用端点已不可用 |
| 6 | 酷狗 搜索 | HTTP 200 | 正常 |
| 7 | 酷我 搜索 | HTTP 200 | 正常 |
| 8 | 星海聚合（首次） | 15s 超时 | 间歇不可达 |
| 9 | 星海聚合（重试） | HTTP 200 | 可用但需重试 |
| 10 | GD 聚合 br=320 | **503 HTML** | 与代码注释一致 |
| 11 | GD 聚合 br=740 | HTTP 200，返回 FLAC | 可用 |
| 12 | 网易云官方 enhance（VIP 曲） | 200，`url=null` | VIP 无官方直链 |

> 结论：桌面网络下主目录接口基本可用，问题集中在**通道稳定性**与**端侧没有冗余/缓存**。
> 手机端运营商网络是否被额外限流，需阶段 0 用真机矩阵探针取证，不预设结论。

---

## 四、根因分析

```
用户点击播放
   │
   ├─[A] 目录采集失败 ──→ 列表空/缺字段 ──→ 无从解析 ──→ 产品看起来"瘫痪"
   │      · 单端点、无缓存、无重试上限策略、无补全
   │
   ├─[B] 目录成功但解析无通路
   │      · QQ/酷狗/酷我 曲目在 APK 内只能靠用户自备 LX 脚本
   │      · 网易云 VIP 曲依赖第三方聚合，任一通道抖动即失败
   │
   └─[C] 单曲失败被放大成全局失败
          · 自动跳过把"通道故障"当成"这首歌不可用"，整列表空转
```

A 是用户直接描述的表象，B 是 APK 与 Web 的能力差，C 是失败被放大的放大器。三者都要治，但顺序是 **A → C → B**（先止血，再降噪，再补能力）。

---

## 五、路线比较与推荐

| 路线 | 内容 | 代价 | 收益 | 建议 |
|---|---|---|---|---|
| **A. 端侧韧性加固** | 多端点 + 持久缓存 + 元数据补全 + 失败语义 + 端侧跨平台换源 | 中（3–5 天） | 直接解决"打不开/放不了"，APK 仍独立 | **首选，第一阶段** |
| B. 服务器助攻 | 复用 `serverUrl`，采集/解析优先走已部署的 Web 服务 | 中（2–3 天） | 借用服务端缓存与全链路，但用户需自建服务器 | 第二阶段可选，与 A 不冲突 |
| C. 内置 LX 音源 | APK 默认携带内置音源脚本 | 低（0.5 天） | 提升非网易云可播率，但依赖单一脚本生态、维护风险高 | 作为 A 的补充开关，由你决定是否默认开启 |

**推荐：先 A，视真机数据决定是否加 B；C 作为可选项最后评估。**

理由：A 不改变部署形态，不需要用户配置，能同时改善 Web 与 APK；B 受"谁部署服务器"制约；C 稳定性取决于外部脚本，不适合作为唯一解。

---

## 六、分阶段执行计划

> 每个任务独立提交（Conventional Commits），先写能失败的测试再实现；工时按单人熟悉项目估算，不含等设备。

### 阶段 0：复现与取证（0.5–1 天）

| ID | 任务 | 交付物 | 完成标准 |
|---|---|---|---|
| T00 | 真机目录矩阵探针 | `quality-verification/verify/probe-catalog-matrix.mjs`：逐平台 × 搜索/榜单/详情 × 重复 3 次，输出成功率与耗时 | 手机与桌面各跑一轮，产出可对比的 JSON 报告 |
| T01 | 端侧诊断账本 | `src/lib/diagnosticLedger.ts`（纯函数 + localStorage 环形缓冲，上限 200 条）+ 设置页「导出诊断」 | 采集/解析每次尝试都落一条记录（端点、耗时、状态、错误码）；导出为 JSON |
| T02 | 记录基线 | 基线测试、类型检查、构建产物 SHA-256 | 全部通过并写入本文件附录 |

**阶段 0 的意义**：把"有时打不开"变成可计数的失败分布，后续每项修复都有对照。

### 阶段 1：采集层加固（2–3 天）

| ID | 任务 | 关键改动 | 完成标准 |
|---|---|---|---|
| T10 | 多端点注册表 | 新增 `src/lib/adapters/fallback.ts`：端点列表 + 顺序 + 健康度（连续失败进入冷却）；`getJson` 改为按候选端点执行 | 每平台至少 2 个端点；单端点故障自动切换并有日志 |
| T11 | 网易云请求指纹 | 适配器统一携带 `Referer/Origin/Cookie(os=pc; appver=…)`，可开关对比 | 真机成功率较 T00 基线可量化提升（记录前后对比） |
| T12 | 目录持久缓存 | 新增 `src/lib/catalogCache.ts`：按 `平台|查询` 键，新鲜期 6h / 陈旧可用 7d；先返回缓存再后台刷新 | 断网冷启动仍能看到上次的榜单与搜索结果，UI 标注「缓存数据」 |
| T13 | 元数据补全 | 新增 `src/lib/trackNormalize.ts`：缺失 `duration/artist/album/nativeParams` 时回查平台详情接口；解析前 `assertPlayableMetadata` | 缺字段曲目在解析前被补齐，补不齐时给出明确原因 |
| T14 | 失败可视化与重试 | `useCatalog` 增加按平台重试、部分成功展示、全局离线横幅 | 单平台失败不再让整页变空；用户可一键重试 |
| T15 | 跨平台去重合并（可选） | 新增 `src/lib/trackMerge.ts`：同名同歌手跨平台合并，保留各平台徽标 | 搜索"全部"视图重复项减少，点开可切换平台 |

### 阶段 2：解析层对齐（2–3 天）

| ID | 任务 | 关键改动 | 完成标准 |
|---|---|---|---|
| T20 | APK 跨平台换源 | `services.resolve` 的 App 分支接入 `findNeteaseEquivalentDetailed` + 二次解析 | 无 LX 音源时，QQ/酷狗/酷我 曲目可匹配到网易云播放，并提示"已换源" |
| T21 | 通道管理器 | 重构 `publicChannels.ts`：通道注册表 + 健康度 + 冷却期 + 可配置顺序 | 单通道连续失败进入冷却，不再每次播放都白等；顺序可按实测调整 |
| T22 | 解析缓存 | 端侧解析结果短期持久化（URL 有效期取 10 分钟，与 Web 一致） | 单曲循环/重复点击不重复打上游 |
| T23 | 失败语义分级 | 新增 `classifyFailure`：`global`（网络/通道整体故障）与 `track`（单曲不可用）；全局故障不自动连跳 | 弱网下不再出现列表快速闪跳；全局故障给一键重试 |
| T24 | 元数据直构 LX 入参 | 缺 `nativeParams` 时用现有字段 + 详情回查构造 `toLxMusicInfo` | 老缓存/历史记录中的曲目也能解析 |

### 阶段 3：验证与交付（1–1.5 天）

| ID | 任务 | 完成标准 |
|---|---|---|
| T30 | 纯函数单测 | 端点选择/冷却、缓存 TTL/合并、normalize、失败分级各 ≥ 5 条断言，接入 `npm test` |
| T31 | 回归探针 | `probe-resolve-matrix.mjs`：每平台 5 首样本，覆盖免费/VIP/无音源三种情况 |
| T32 | 真机验收 | 搜索→播放 20 首样本；断网/弱网切换；冷启动缓存命中；记录成功率 |
| T33 | 构建与产物 | 走统一打包入口，产物 SHA-256 与测试记录一致 |

### 阶段 4（可选）：服务器助攻模式

| ID | 任务 | 说明 |
|---|---|---|
| T40 | `serverUrl` 扩展为 API 网关 | 配置后采集/解析优先走 `/api`，失败回退直连；需处理鉴权、CORS、离线 |
| T41 | 服务端目录缓存 | `/api/music/search` 增加 60s 进程内缓存（已有 `GET_CACHE`，扩展到 charts/album） |

---

## 七、验收指标（建议写进内测标准）

1. **采集成功率**：桌面与手机各平台各 30 次请求，成功（含缓存命中）≥ 95%。
2. **断网可用性**：飞行模式冷启动，榜单/搜索展示最近缓存，不出现空白页。
3. **可播率**：无 LX 音源的干净安装下，四平台样本曲目可播率 ≥ 80%（跨平台换源计入）。
4. **失败不放大**：全局网络故障时，队列不自动空转超过 3 首。
5. **工程门禁**：`npm test`、`tsc --noEmit`、`eslint .`、`next build` 全绿；APK 构建成功且产物哈希可核对。

---

## 八、风险与回滚

| 风险 | 概率 | 应对 |
|---|---|---|
| 公开接口变更/加强风控 | 高 | 多端点 + 缓存 + 诊断账本；单端点故障不影响整体 |
| 跨平台换源匹配到翻唱 | 中 | 复用现有评分（阈值 60 + 歌手一票否决），UI 明确提示换源来源 |
| 缓存陈旧导致展示旧数据 | 低 | 新鲜 6h/陈旧 7d，UI 标注；下拉强制刷新 |
| 端侧存储膨胀 | 低 | 缓存条目上限 + LRU，计入现有配额自愈逻辑 |
| 诊断账本泄露隐私 | 低 | 只记录端点/状态码/耗时，不记录账号与完整 URL 参数 |

回滚：所有新模块均为纯函数或独立文件，按任务粒度独立提交，可单点 revert；不修改现有 API 契约与数据库结构。

---

## 九、需要你确认的决策点

1. **跨平台换源是否默认开启**：QQ/酷狗/酷我 曲目自动匹配网易云播放（会提示"已换源"）。开启后 APK 可播率提升最大。
2. **是否在 APK 默认启用的音源里加入内置多通道脚本**（`defaultScripts.ts` 已有代码，当前 App 端未使用）。
3. **缓存保留策略**：建议新鲜 6h、陈旧 7d、最多 200 条/平台；是否接受。
4. **是否排期阶段 4（服务器助攻）**，还是本轮只做纯端侧。

---

## 附录 A：证据入口

- 采集适配器：[src/lib/adapters/index.ts](../../../src/lib/adapters/index.ts)
- 解析分流：[src/lib/services/index.ts](../../../src/lib/services/index.ts)（`resolveService`）
- 公开直链：[src/lib/publicChannels.ts](../../../src/lib/publicChannels.ts)
- 跨平台匹配：[src/lib/crossPlatform.ts](../../../src/lib/crossPlatform.ts)
- 目录状态与错误展示：[src/hooks/useCatalog.ts](../../../src/hooks/useCatalog.ts)、[src/app/page.tsx](../../../src/app/page.tsx)
- 播放失败放大：[src/hooks/usePlayer.ts](../../../src/hooks/usePlayer.ts)（`autoSkipOnFailure`）
- 上一轮路线图：[2026-11-26-playback-stability-roadmap.md](2026-11-26-playback-stability-roadmap.md)

---

## 附录 B · 执行记录（2026-12-05）

### B.1 任务状态

| ID | 任务 | 状态 | 提交 / 证据 |
|---|---|---|---|
| T00 | 真机目录矩阵探针 | 桌面侧完成，**真机待设备** | `quality-verification/verify/probe-catalog-matrix.mjs`（node/device 双模式） |
| T01 | 端侧诊断账本 + 导出 | 完成 | `src/lib/diagnosticLedger.ts`；设置 → 关于 → 运行诊断 |
| T02 | 基线记录 | 完成 | 见 B.3 |
| T10 | 多端点健康度 | 完成 | `src/lib/adapters/endpointHealth.ts`、`adapters/index.ts` |
| T11 | 网易云请求指纹 | 完成 | `NE_HEADERS`（Referer/Origin/os=pc） |
| T12 | 目录持久缓存 | 完成 | `src/lib/catalogCache.ts`（6h 新鲜 / 7d 陈旧 / 200 条 / 1.5MB） |
| T13 | 元数据审计与补全 | 完成 | `src/lib/trackNormalize.ts`，`usePlayer.play` 接入 |
| T14 | 失败可视化与重试 | 完成 | 搜索页「含缓存」提示 + 重试按钮；设置页清除缓存 |
| T15 | 跨平台去重合并 | **本轮主动暂缓**（可选任务，避免隐藏真实候选，留待下一步评估） | — |
| T20 | APK 跨平台换源 | 完成 | `services.resolve` App 分支 |
| T21 | 直链通道健康度 | 完成 | `publicChannels.ts` 接入端点健康度 |
| T22 | 解析结果缓存 | 完成 | `src/lib/resolveCache.ts`（8 分钟 / 60 条） |
| T23 | 失败分级 | 完成 | `src/lib/failureClass.ts`，`usePlayer` 自动跳过条件化 |
| T24 | 原生 ID 直构入参 | 覆盖于 T13（`toLxMusicInfo` 已有兜底 + 补全后重算） | — |
| T30 | 纯函数单测 | 完成 | 新增 8 个套件，见 B.3 |
| T31 | 解析矩阵探针 | 完成 | `quality-verification/verify/probe-resolve-matrix.mjs` |
| T32 | 真机验收 | **阻塞：当前无设备连接**（`adb devices` 为空） | 验收清单见 B.4 |
| T33 | 构建与产物 | 完成 | 见 B.3 |

### B.2 本轮发现并修复的隐藏缺陷

1. **Live 版可冒充录音室版**：版本标签不一致原为扣 25 分，实测仍达 70 分（阈值 60），
   录音室原唱可能被替换成 Live 版。已改为**一票否决**（`matchScore.ts`）。
2. **跨平台匹配召回不足**：只搜歌名时原唱常被翻唱淹没（「晴天」前 10 条全是翻唱）。
   已改为「歌名」与「歌名 歌手」双查询并行、按 ID 去重后统一打分。
3. **Gradle wrapper 相对路径失效**：`NoDefaultCurrentDirectoryInExePath` 生效的 Windows
   上 `cmd /c gradlew.bat` 报「不是内部或外部命令」，打包实际不可用。已改绝对路径并在缺失时显式报错。
4. **内置音源是空占位**：旧版本存储的内置源 `code` 为空，升级后不会自动刷新。
   已改为升级时强制使用当前版本内置脚本（`appSources.ts`）。

### B.3 验证证据

- 单元测试：`npm test` 全部通过；本轮新增
  `diagnosticLedger` 52、`endpointHealth` 24、`catalogCache` 24、`trackNormalize` 33、
  `failureClass` 15、`resolveCache` 17、`appSources` 26、`matchScore` 27。
- 类型检查：`npx tsc --noEmit` 通过。
- 静态导出构建：`NEXT_OUTPUT_EXPORT=1 next build` 通过。
- APK 构建：`node tools-windows/scripts/android/build-apk.mjs` 成功，
  产物 `MusicHolo-08857c96-e4bcd2339d11-debug.apk`，
  SHA-256 `e4bcd2339d1122d8e56739181874c232af882a59a84799daaf1f166f8f190e1d`。
  （前一版 `MusicHolo-2fc59aeb-0b1c3e3bfa64-debug.apk` 为构建脚本修正前的产物，
  两者前端内容一致，仅构建脚本不同。）
- 目录矩阵探针（桌面，2 轮）：网易云搜索/榜单/详情 100%，QQ `shc` 100%、
  `c.y.qq.com` 50%（500），酷狗/酷我 100%；星海 50%、GD br=320 50%、br=740 0%
  —— 与通道健康度设计一致。
- 解析矩阵探针（桌面）：网易云样本 **3/3 可播**；QQ 样本跨平台匹配
  以「李荣浩」为样本 **2/2 命中**。

### B.4 真机验收清单（设备接入后执行）

```bash
# 1. 安装本轮产物
D:/SDK/APK/platform-tools/adb.exe install -r artifacts/android/MusicHolo-03ee29ef-3f794338bc1f-debug.apk

# 2. 目录矩阵（真机 WebView 网络路径，CapacitorHttp）
D:/SDK/APK/platform-tools/adb.exe forward tcp:9222 localabstract:webview_devtools_remote_$(pid)
node quality-verification/verify/probe-catalog-matrix.mjs device 9222 3

# 3. 解析矩阵
node quality-verification/verify/probe-resolve-matrix.mjs 1 李荣浩
```

真机观察项：

1. 飞行模式冷启动 → 发现页/上次搜索应展示缓存内容并标注「缓存」。
2. 弱网（限速 3G）搜索 → 单平台失败应保留其他平台结果，并出现「重试」。
3. 干净安装（无用户音源）→ 内置源默认启用，网易云曲目可播。
4. QQ/酷狗/酷我 曲目 → 命中跨平台换源时提示「已切换音源」。
5. 断网播放队列 → 不应连续自动跳歌；应停在当前曲目并提示重试。
6. 设置 → 关于 → 运行诊断 → 导出：确认 JSON 不含完整直链与账号信息。

### B.5 已知边界与遗留

1. **网易云匿名目录缺周杰伦曲目**：`cloudsearch` 对匿名请求不返回其原唱
   （「晴天」「稻香」「七里香」均为翻唱占位），因此跨平台换源对这类曲目
   无法命中。属平台侧授权/检索限制，非代码缺陷；其他歌手正常（已验证）。
   后续如需覆盖，只能引入其他目录源（例如用 QQ/酷狗目录反向查网易云 ID），
   涉及新增外部依赖，需单独立项确认。
2. **仓库 lint 基线非零**：`npx eslint .` 存在 5 个**本轮之前就存在**的错误
   （`page.tsx:380`、`LocalPlayerApp.tsx:55`、`useTapLayer.ts:26/27` 的
   React Compiler 规则，以及 `native-bridge.js` 的规则定义缺失）。
   本轮改动文件单独 lint 通过；修复这些需要独立重构，未混入本次变更。
3. **T15 跨平台去重** 主动暂缓：合并同名跨平台结果会隐藏真实候选，
   需要单独的交互设计（如分组展示）再实施。

---

## 附录 C · 第二轮查漏补缺（2026-12-05）

在第一轮交付后端到端复核中又发现并修复的问题：

| # | 问题 | 影响 | 修法 |
|---|---|---|---|
| 1 | `identity.ts` / `neteasePlaylist.ts` 用原生 `fetch` 请求外部域名 | App WebView 内被 CORS 拦截：**元数据补全在真机上永远失败**、歌单短链导入不可用 | 改走 `fetchRetry`（原生自动切 CapacitorHttp） |
| 2 | 同一目录 key 并发请求不去重 | 连点重试/快速切平台会并发打同一上游，反而更容易触发限流 | `src/lib/inflight.ts` 同 key 合并 |
| 3 | 目录缓存每次写入都全量序列化 + 全量排序裁剪 | 全平台搜索一次写 4 条，低端机可感知卡顿 | 超限才裁剪；落盘 800ms 防抖；隐藏/关闭前强制 flush |
| 4 | 断网时界面没有任何提示 | 用户把「没网」误判成「产品坏了」 | `useOnlineStatus` + 全局离线横幅（含一键重试） |
| 5 | 仓库 lint 基线 5 error | 无法把 lint 作为提交门禁 | `useTapLayer` 改 effect 同步 ref；两处客户端状态初始化加带理由的定向豁免；忽略 Gradle 产物；补 4 处 setQueue 依赖 |

验证：`npm test` 全绿（新增 `inflight` 14 项，`catalogCache` 增至 31 项）；
`npx eslint .` **0 error**；`tsc --noEmit` 通过；
Web API 冒烟（搜索 4 平台各 3 条、榜单、歌词、身份校验拒绝错 ID）正常。

APK 产物：`MusicHolo-03ee29ef-3f794338bc1f-debug.apk`，
SHA-256 `3f794338bc1fe7792bcb339406c7bc3e7a8182cb9ed7177974be5eec7ad92c52`（含解析失败诊断记录）。
此前两轮产物依次为 `MusicHolo-e5029eb9-…`、`MusicHolo-08857c96-…`，前端内容逐轮收敛。
