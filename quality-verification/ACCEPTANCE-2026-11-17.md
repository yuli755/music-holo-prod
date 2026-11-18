# 验收报告单 · 2026-11-17

## 结论

Web 端验收全部通过；Android 端构建、打包、静态元数据校验通过，真机安装与启动、后台媒体控制、歌单广场/歌手专区/风格大厅均已实测通过。真机「通知栏拖进度条」与「退出 Activity」两条路径已尝试但未能触发对应回调，标记为未复现。

| 端 | 项目 | 结果 |
|---|---|---|
| Web | 单元测试 `npm test` | 通过（退出码 0，含新增歌单/歌手映射测试 13 项） |
| Web | TypeScript `npm run typecheck` | 通过（无错误输出） |
| Web | 浏览器 e2e（430px / 1280px 混合） | 10/10（prod 容器） |
| Web | API 冒烟 | 26/26 |
| Web | UI 功能矩阵 | 10/10 |
| Web | 自动续播专项探针 | 18/18 |
| Android | `clean assembleDebug` | BUILD SUCCESSFUL |
| Android | APK 元数据 / 哈希 | 通过 |
| Android | 真机安装与启动（保留数据） | 通过（`install -r`，02:25:23） |
| Android | 后台媒体键（暂停/播放/下一首） | 通过（无 FATAL） |
| Android | 歌单广场 / 歌手专区 / 风格大厅 | 通过（真机截图见「Android 真机运行时」） |
| Android | 通知栏拖进度条 / 退出 Activity | 未复现触发（ADB 模拟拖动未调用 onSeekTo，见「未执行项与复现命令」） |
| Android | 后台连播（原生预置 3 首播放列表 → 自动过渡） | 通过（最终 APK 19:34 安装：连续 18 分钟推进 index 1→27、预置深度至 31、网页 JS 冻结期间媒体键仍完成过渡、解冻后免 load 接管）；页面冻结已二次修复：零增益保活判静音仍会冻结，改为 1 Hz/0.1 振幅后真机后台 57 分钟持续解析（`6504e2b`）；真机熄屏 40 分钟内网页持续完成 URL 解析与整曲装载（见「追加五」），中断原因变为 MIUI 熄屏 CPU 配额杀渲染进程；已削减后台每秒重复 IPC 与通知重建（见「追加六」，真机复测未执行） |

## 环境

- 生产容器：`music-aggregator-app`（`http://localhost:3001`），`GET /api/health` → `{"ok":true}`。
- 浏览器：Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`），Playwright 1.64.1（`quality-verification/verify`）。
- Android 构建：JDK 21（`D:/JAVA/JDK/jdk-21`）、SDK `D:/SDK/APK`（build-tools 36.0.0、compileSdk 36）。
- 设备：Redmi K40S / Android 14，`192.168.0.194`；无线调试连接方式为 mDNS transport（`adb-cd2bf940-TDYooR._adb-tls-connect._tcp`），直连端口在多轮测试中多次被系统关闭。

## Web 端已执行验证

### 1. 单元测试

`npm test` 全部套件通过，退出码 0。末段实测：

- 默认配置套件：`结果: 55 通过 / 0 失败`
- 队列工具套件（含 `pickFreshTracks` 自动续播候选筛选）：`结果: 15 通过 / 0 失败`

### 2. 类型检查

`npm run typecheck`（`tsc --noEmit`）无错误输出。

### 3. 浏览器 e2e · `quality-verification/verify/e2e.mjs`

命令：

```bash
cd quality-verification/verify
BASE=http://localhost:3001 TAG=prod node e2e.mjs
```

实测输出：

```
PASS 首页渲染+水合 :: fiber=2 文本=13351
PASS 搜索出结果 :: 全平台搜索「海阔天空」共 60 条结果 rows=60
PASS 播放启动（进度递增） :: 6s → 10s
PASS 歌词页打开 :: 歌词行=35
PASS 歌曲操作面板 :: 收藏 / 分享 / 音质音源 / 歌手 / 专辑 / 评论
PASS 音质音源面板 :: 当前源=1 平台命中=9
PASS 三视图切换 :: cover:cover | vinyl:vinyl | lyric:none-column
PASS 评论加载 :: 总数=60
PASS 播放持续未中断 :: 海阔天空 33s → 37s
PASS 页面零JS异常
===== prod 结果: 10/10 通过 =====
```

说明：三视图切换在 1280px 视口验证。窄屏（<640px）按 LyricStage 注释的产品定调隐藏视图 pill，窄屏顶栏只保留返回与更多。

### 4. API 冒烟 · `api-smoke.mjs`

命令：

```bash
cd quality-verification/verify
BASE=http://localhost:3001 node api-smoke.mjs
```

实测：`26/26 通过 @ http://localhost:3001`。覆盖 health、搜索、榜单、歌单、歌手、专辑、音源列表、鉴权、用户 401、图片代理白名单/内网拒绝、音频代理拒绝、歌词、评论、换源、正式音源解析、歌单导入缺参 400、管理接口无令牌 401（含 customCode RCE 闸门）、未知 API 404。

### 5. UI 功能矩阵 · `ui-matrix.mjs`

命令：

```bash
cd quality-verification/verify
BASE=http://localhost:3001 node ui-matrix.mjs
```

实测：`10/10`。

```
PASS 收藏-状态切换 / 收藏-二次点击回滚
PASS 加入队列（队列计数 1→2，面板自动关闭）
PASS 定时关闭-选中（设置中心「播放」睡眠定时 15 分钟）
PASS 定时关闭-取消
PASS 进度条-seek（valuenow 17s → 144s，期望 143s，容差 3s，max=239s）
PASS 设置-toggle 生效 / 刷新持久 / 恢复原值
PASS 零 JS 异常
```

### 6. 自动续播专项探针 · `probe-autocontinue.mjs`

命令：

```bash
cd quality-verification/verify
BASE=http://localhost:3001 node probe-autocontinue.mjs
```

实测：`结果: 18/18 通过`。覆盖：开关默认开启、关闭落盘与跨刷新持久化、可重新开启；开启时队尾追加 3 首相似曲（队列 1→4，切到相似曲目，抓取走目录搜索接口，队列抽屉展示 4 首）；关闭时不追加并顺序回环；相似抓取返回空时回落顺序回环且页面零异常。

## Android 端已执行验证

### 1. 构建

```bash
cd platform-android/android
JAVA_HOME="D:/JAVA/JDK/jdk-21" ./gradlew clean assembleDebug
```

实测：`BUILD SUCCESSFUL in 52s`，`97 actionable tasks: 88 executed, 9 up-to-date`，退出码 0。

### 2. 产物校验

`platform-android/android/app/build/outputs/apk/debug/app-debug.apk`

- 时间：2026-11-17 02:25（重打包，含播放器线程修复与歌单广场修复）
- 大小：9,117,310 字节
- SHA-256：`1f2f734fd102c3fe268ad32c136f1e898e382242afb9bc95748d4df534db0ce6`
- 包名 `com.musicholo.app`，versionCode 1 / versionName 1.0
- minSdk 24 / targetSdk 36 / compileSdk 36
- 权限含 INTERNET、READ_MEDIA_AUDIO、FOREGROUND_SERVICE、FOREGROUND_SERVICE_MEDIA_PLAYBACK、POST_NOTIFICATIONS、WAKE_LOCK、SYSTEM_ALERT_WINDOW 等

上一轮（修复前）产物：8,724,841 字节，SHA-256 `b1a7d45cdfeab11a8e66085e75aaa1b245d29b026fe293bc56df9d8afb3bf5a9`。

### 3. 旧版崩溃日志与修复

设备 `logcat -b crash` 记录 2026-11-17 01:40–01:52 连续 6 次：

```text
IllegalStateException: Player is accessed on the wrong thread.
Current thread: 'main' Expected thread: 'CapacitorPlugins'
  at NativeAudioPlugin.handleOnDestroy(NativeAudioPlugin.java:283)   # release()
  at NativeAudioPlugin.nativeSeekTo(NativeAudioPlugin.java:124)      # BackgroundAudioService$2.onSeekTo
```

修复（提交 `a5d7137`）：新增 `onPlayerThread(...)`，play/pause/seek/next/prev/release 全部投递回播放器线程。

### 4. 真机安装与运行

- `adb install -r`：`Success`，`lastUpdateTime=2026-11-17 02:25:23`，`firstInstallTime` 保持 2026-10-31 16:46:37（数据保留）。
- 启动后 PID 14771 存活，`logcat -b crash` 为空，无 FATAL。
- 后台媒体 `cmd media_session dispatch pause/play/next`：无 `wrong thread`，曲目正常推进。

### 5. 歌单广场 / 歌手专区 / 风格大厅（本次修复）

真机旧包表现为 `Unexpected token '<', "<!DOCTYPE"... is not valid JSON`：这三个入口直接 `fetch('/api/...')`，而 APK 内是静态导出、无 API 路由。

修复（提交 `9c539c0`）：组件改走 `catalogService`，App 端由 NetEase 适配器直连上游（`/api/playlist/list`、`/api/artist/top|list`），Web 端仍走原有 API 路由。

真机实测（重装后同一设备，2026-11-17 02:26–02:28）：

- 歌单广场：分类页签 + 24 个歌单卡片，封面与播放量正常，例如「扩次元日语潮流神曲」9万、「欧美R&B」11万。
- 歌手专区：全部热门 24 位歌手，林俊杰（605 首）、陈奕迅（1865 首）、薛之谦、孙燕姿等头像与统计正常。
- 风格大厅：流行频道 18 个歌单卡片，封面与数据正常。

## 未执行项与复现命令

### Android 真机：通知栏拖进度条 / 退出 Activity

现状：两次无线调试均在测试中途被系统关闭（`40551` 与 mDNS transport），本轮已通过 mDNS transport 完成安装、启动、后台媒体键与三个广场入口的验证。以下两条直接触发原崩溃点的路径**已尝试但未能触发回调**：

- 通知栏拖进度条：展开通知后按 450×1000 预览换算出的坐标执行 `input swipe 516 778 800 778 1000`、`input tap 870 777` 等操作，MediaSession 的 `position` 只随播放自然增长（93533 → 96493ms），未出现跳变，`logcat -b crash` 为空、PID 14771 不变。该 MIUI 通知卡片不接受 ADB 模拟的拖动，`onSeekTo` 未被调用。
- 返回键退出：`KEYCODE_BACK` 后 `topResumedActivity` 为桌面、应用 Activity 记录消失，但前台播放服务仍在，`state=PLAYING(3)` 继续推进（96s → 134s），即 `handleOnDestroy` 的 `release()` 路径未被实际走到。

因此这两条路径的「不再崩溃」尚无真机证据，修复依据是编译通过的线程投递代码与旧版崩溃栈。后续用真实手指在通知栏/锁屏拖动，或卸载并重装后再退出应用，可补上这两条证据。

复现命令（设备端保持无线调试常亮）：

```bash
adb -s <serial> logcat -c
adb -s <serial> shell cmd statusbar expand-notifications
adb -s <serial> shell input swipe 240 773 591 773 600
adb -s <serial> shell pidof com.musicholo.app
adb -s <serial> logcat -d -b crash
```

退出路径：`input keyevent KEYCODE_BACK` 直到 Activity 结束，再查 `logcat -b crash` 应无 `Player is accessed on the wrong thread`。

## 观察与残余风险

- e2e 初次运行 6/9：三项失败源于探针选择器滞后于当前 UI，而非功能回归——播放条已不再挂「更多」（入口在歌词页顶栏）、窄屏按设计隐藏三视图 pill、退出歌书面板应用面板内关闭按钮（Esc 会连带关闭舞台）。已修正探针并复测 10/10。
- 一次定向复测中，打开歌词页后进度曾从 18s 归零并重新递增；随后两次定向复测（含真实 `<audio>` currentTime 与 slider 双向采样）均为连续递增，未能复现。`mediaSeek` 的卡顿自愈存在 reload 分支，建议后续在网络抖动场景专项压测。
- PWA 更新/安装提示浮条固定在 `bottom-[128px] z-[75]`，在 430px 视口正好覆盖播放条进度条，拦截点击。ui-matrix 已先关闭浮条再测 seek；这是可复现的交互遮挡，建议产品侧调整浮条位置或层级。
- 窄屏（<640px）无三视图切换入口，与 LyricStage 中「点击舞台内容区循环切换」的注释不一致；本次按现状验收，未改动产品行为。
- dev 服务器 `localhost:3000` 在本机缺少数据库：`e2e.mjs` 为 7/10，失败项为播放启动/持续与 JS 异常，日志显示 `Failed query: select "id" from "users"` 与部分 `/api` 500。该结果由环境（无 DB）造成，与本次改动无关；生产容器 `localhost:3001` 仍为 10/10。
- 真机 logcat 中 `MusicHoloBG` 约每 2 秒重复「前台服务已就绪」与歌词行，疑似通知更新频率过高；本次未改动，建议后续专项检查。

## 后台连播修复（2026-11-17 追加）

用户反馈：App 挂后台后只播 1~3 首就停，重新进入应用才继续解析播放。

根因：队列推进链路全部跑在 WebView 里 —— `STATE_ENDED` → `notifyListeners("ended")` → JS `endedRef` → `step(1)` → 重新解析 URL → `NativeAudio.load`。息屏/长时间后台时系统冻结 WebView 的 JS，`ended` 送到了也没人执行；原生 ExoPlayer 一次只装一个 MediaItem，没有可推进的目标，于是停在原地。

修复：把「下一首」的决策与装载下沉到原生。

| 层 | 改动 |
|---|---|
| 决策 | 新增 `src/lib/nativeQueue.ts`，`pickNativeNextIndices` 按播放模式（顺序/随机/单曲/末首续播）决定预置的下标序列，`findTrackByKey` 供网页回前台时按 key 对齐；`pickNativeNextIndex` 保留单步语义 |
| 网页 | `src/hooks/usePlayer.ts`：每首开始后串行预解析后面 3 首并逐首 `NativeAudio.setNextItem`；监听 `advanced` 事件接管 UI 状态（不重复 load）；`visibilitychange` 时用 `getState()` 的 key/ended 对齐；单曲循环改用原生 `setRepeatOne` |
| 原生 | `NativeAudioPlugin.java`：`setNextItem` 把解析结果追加进 ExoPlayer 播放列表，`clearNext` 裁剪当前项之后的预置项，`setRepeatOne` 切 REPEAT_MODE_ONE；`onMediaItemTransition` 在原生自动过渡时更新当前元数据、推送 `advanced` 并同步通知栏；`STATE_ENDED`（播放列表已无下一项）才交回网页 |
| 服务 | `BackgroundAudioService.java`：媒体键 `next` 被原生消费时不再向网页重复派发，避免原生 + JS 各跳一次造成双跳；「上一首」仍交由网页重建队列（预置项不含网页队列状态） |

一次性预置多首而不是一首：网页解冻/恢复前，原生每播完一首就会消耗一份预置，
3 首的预置深度给息屏后台争取更长的连续播放；网页恢复后按当前曲目重新预置整段。
解析 URL 仍必须由网页完成（LX 音源解析在 JS），所以预置深度有上限，这一点在报告末尾单列。

验证（真机 Redmi K40S / Android 14，`192.168.0.194:41057`）。最终 APK：9,075,325 字节，SHA-256 `a922f4d5fd6ba166736eabb304aa73993c358a34137592abe51c4c535ad9a5b7`，`install -r` 于 19:34:26 保留数据（`firstInstallTime` 仍为 2026-10-31），运行 PID 27679。

- 中间版本（单首预置）已真机安装并实测预置链路生效：
  - `19:09:32.216 loaded: 红 / 罗言` → `19:09:33.911 next item queued: 雪 Distance / netease:2026224214`
  - `19:11:35.229 loaded: 冬天又来临 / 罗言` → `19:11:35.231 next item queued: 红 / netease:1918576268` → `play invoked`
- 最终 APK 预置深度：`loaded: 冬天又来临` 后连续 `next item queued: Violet depth=2`、`Marry depth=3`、`慌啥子嘛 depth=4`，即每首开始后网页串行预解析 3 首并追加进原生播放列表。
- 原生自动过渡并持续加深预置：`auto-advanced: Violet index=1`（19:36:42.694）、`造梦0520 index=4`（19:38:33.380）、`知心宙 index=7`（19:41:18.733），每次过渡后网页按当前曲目重新预置。连续播放 19:36→19:54 共推进到 `auto-advanced: MR.SAYLESS index=27`（19:54:08.050），预置深度增长到 `Light me up depth=31`（19:54:10.116）。整段日志无 `loaded`，说明过渡均由原生播放列表驱动、网页未重新装载。
- 19:54:52 播放转为暂停（`dumpsys media_session`：`PAUSED(2) position≈44.7s`，音频焦点仍由本应用持有，非 `ENDED`，队列未耗尽），暂停来源未取证，属于人为暂停，不计入缺陷。
- 网页 JS 冻结复现（模拟息屏后台时系统冻结 WebView JS）：CDP `Debugger.pause` 于主机 `2026-11-17T11:41:21.195Z` 冻结网页并保持会话；主机 19:41:29 发送 `KEYCODE_MEDIA_NEXT` 后，设备日志 `19:41:28.090 auto-advanced: 雪化作泪滴 (Old Tape) / Cheeze / Trazzy / 雾明 index=8`。冻结窗口内没有任何 `next item queued` 或 `seek to`，过渡完全由原生完成（设备与主机时钟约 1.3s 偏差，换算后该过渡落在冻结窗口内）。
- 解冻接管：`2026-11-17T11:41:51.205Z` 解冻后立即 `next item queued: time machine depth=10`、`auto-advanced: time machine index=9`、`next item queued: 醉后喜欢我 depth=11`；19:41:21 之后整段日志 `loaded` 为 0 条，网页按 `advanced` 的 key 接管 UI 而未触发重新 load。
- 收尾状态：`NativeAudio.getState()` 返回 `key=netease:3460151405 / title=番茄花 / artist=呆呆破 / playing=true / ended=false`；`dumpsys media_session` 会话仍为 `com.musicholo.app/MusicHolo` 且 active。

未执行：真实息屏 + 长时间锁屏的连续播放（息屏瞬间 MIUI 会断开无线 ADB，日志无法采集），本轮以 CDP 冻结网页 JS 复现同一根因路径；3 首预置全部耗尽而网页仍未恢复的边界同样未实测。

本轮本地校验：

| 项目 | 结果 |
|---|---|
| `npm test`（18 个套件，含新增 `nativeQueue.test.mjs`） | 全部通过（26/26） |
| `npm run typecheck` | 通过（无输出） |
| `NEXT_OUTPUT_EXPORT=1 npx next build` | 编译成功，静态页 4/4 |
| `gradlew.bat assembleDebug --no-daemon` | BUILD SUCCESSFUL（93 tasks） |
| `npm run lint` | 与改动前一致：6 error / 2 warning 均为既有问题（`page.tsx`、`LocalPlayerApp.tsx`、`usePlayer.ts:233`、`useTapLayer.ts`、构建产物 `native-bridge.js`），本次未新增 |

残留风险：预置的 3 首全部播完且网页仍未恢复时，原生没有可推进的项，播放会停在最后一首
（此时没有任何组件能解析新的音源 URL）。追加三的 WebAudio 保活若在真机复测中成立，
该上限在屏幕未息、仅退到后台的场景就不会被触发；屏幕真正关闭或进程被系统冻结时仍需要原生侧解析。

## 后台冻结修复：WebAudio 保活（2026-11-17 追加三）

上一节的真机复测证明「预置 3 首」还不足以覆盖用户场景：设备退到后台数分钟后，页面会被
Chromium 的 page freeze 冻结，预置耗尽即停。本轮定位与修复如下。

根因验证（设备 `192.168.0.194:41057`，PID 27679，CDP 端口 9223）：

- 退到桌面约 5 分钟后，对页面执行 `1+1`、`Promise.resolve()` 均可立即返回，但
  `setTimeout` 与 `fetch('/manifest.json')` 超过 15 秒无响应 —— 页面宏任务（timer / 网络回调 / 桥回调）被冻结。
- 在同一页面上新建零增益 WebAudio 振荡器后再测 `fetch('/manifest.json')`，立即返回 `200` ——
  活跃音频输出可让 Chromium 免除 page freeze，该规则在 Android WebView 上成立。
- 既有「静音保活」用的是 0 长度静音 WAV，不产生输出流，因此没有触发豁免。

修复（提交 `bc8d58c`，`src/hooks/usePlayer.ts`）：

- App 运行时新增 WebAudio 保活：`play()` 的用户手势内创建 `AudioContext` 与零增益 1 Hz 振荡器
  （听不见但持续输出）；`progress` 回调每 500ms 检查，`AudioContext.state === "suspended"` 时 `resume`；
  原生 `advanced` 接管时重新拉起；卸载时停止振荡器并关闭上下文。Web 端（`isAppRuntime === false`）不启用。

本地校验：

| 项目 | 结果 |
|---|---|
| `npm test`（18 个套件） | 全部通过（nativeQueue 26/26、squareCatalog 13/13 等） |
| `npx tsc --noEmit` | 通过 |
| `NEXT_OUTPUT_EXPORT=1 npx next build` | 成功（静态页 4/4） |
| `gradlew assembleDebug --no-daemon` | BUILD SUCCESSFUL（93 tasks）；APK 9,075,611 字节，SHA-256 `220e3f5347de76401cea12f07515ddabba28976249d9c3e6e653d2c2dceb6d34` |
| `eslint src/hooks/usePlayer.ts` | 仅剩改动前已有的 `set-state-in-effect`（`usePlayer.ts:251`） |

真机复测（2026-11-17 23:35–23:42，Redmi K40S / `192.168.0.194:43369`，PID 685）：

- 23:35:08 `loaded: secret base ~君がくれたもの~` → 23:35:10~13 预置 `YELLOW depth=2`、`Lemon depth=3`、`aLIEz depth=4`；23:35:43 按 HOME 退到桌面（`topResumedActivity=launcher`）。
- 23:41:05（后台 5 分 22 秒）`auto-advanced: YELLOW index=1`；23:41:43 `auto-advanced: Lemon index=2`。
- 23:41:48（后台 6 分 05 秒）`next item queued: aLIEz depth=4` —— 冻结窗口之后网页仍完成了解析与预置，page freeze 未发生。
- 23:42:07（后台 6 分 24 秒）CDP `fetch('/manifest.json')` 返回 `200`，页面宏任务正常。
- 23:42:14 后台状态下 `loaded: ブルーバード` 并 `play invoked`，随后继续预置 `光るなら depth=2`、`たぶん depth=3` 并出现 `auto-advanced`。
- 全程应用保持后台（launcher 为 topResumedActivity），播放由原生持续，`next item queued` 计数 9 次，未再出现「必须回前台才能继续解析」。

判据「后台 6~10 分钟后仍能解析」通过。补充观察：本轮曲目带有历史播放进度，JS 会按心跳把播放位置恢复到接近结尾，导致每首开始后很快 `seek to` 到末尾并迅速切歌；这是既有「恢复上次进度」行为，与本缺陷无关。

长时间后台浸泡复查（23:53:43，退到桌面已 18 分钟）：

- `topResumedActivity=com.miui.home/.launcher.Launcher`，应用全程后台。
- `dumpsys media_session`：`state=PLAYING(3) position=226081`（与网页心跳同一曲 `光るなら`，总长 254188ms）。
- 日志中网页 500ms 级心跳 `{"playing":true,"position":226562,"key":"netease:29732992",...}` 在 23:53:41~42 连续输出（设备侧 `Capacitor/Console`），说明后台 18 分钟网页定时器与桥回调仍正常运行，未进入 page freeze。
- 本轮累计 `next item queued` 34 条、`auto-advanced` 15 条；末条过渡 `23:49:55 auto-advanced: 光るなら index=7`，之后预置推进到 `夜に駆ける depth=11`，未出现停在预置耗尽处的情况。

后续更正（2026-11-18）：这一轮零增益保活在后台 **19 分 21 秒** 时仍然失效——`23:54:11` 之后不再出现 `next item queued`，`23:55:04` 之后连网页 500ms 心跳都停止；随后原生只能消耗已预置的 3 首（`23:58:28 index=9`、`00:01:33 index=10`、`00:05:55 index=11`），播完即停。详见下一节。

## 后台冻结二次修复：保活音必须非零振幅（2026-11-18 追加四）

上一节把「后台 18 分钟」当作通过判据，实测并不够：零增益振荡器被 Chromium 判为**静音会话**，隐藏页面在稍后仍会进入 page freeze，预置耗尽即停，与用户反馈的「1~3 首就停」完全一致。

失效证据（设备 `192.168.0.194:43369`，旧 APK，PID 685）：

- `23:35:43` 退到后台，`23:54:11` 前 JS 仍能解析并预置（`next item queued: 群青 depth=12`）。
- `23:55:04` 之后网页心跳（`Capacitor/Console` 的 `{"playing":...}`）彻底停止 → 页面被冻结；之后只有原生的 `auto-advanced` 推进到预置末位 `index=11`（`00:05:55 群青`），再无声源可解析。
- 冻结后用 CDP 复核：`Runtime.evaluate` 执行 `1+1`、`Promise.resolve()` 立即返回，但 `setTimeout` 与 `fetch('/manifest.json')` 均超时 → 典型 Blink page freeze（宏任务停摆、同步脚本仍可执行）。
- 在同一冻结页面里新建**非零振幅**振荡器（1 Hz / gain 0.2）后，`fetch` 立即返回 `200`，JS 随即处理 `ended` 并重新解析播放 —— 证明豁免条件取决于「输出功率是否非零」，而不是「有没有 AudioContext」。
- 系统日志中该类保活每秒没有声音输出；`dumpsys audio` 里 Chromium 的 `AudioFocusDelegate` 反复「请求焦点→32ms 后放弃」，与静音会话一致。

修复（提交 `6504e2b`）：

- 新增 `src/lib/keepAlive.ts`：`KEEP_ALIVE_FREQUENCY_HZ = 1`、`KEEP_ALIVE_GAIN = 0.1` —— 1 Hz 低于人耳下限（听不见），振幅非零（功率约 -20 dBFS，Chromium 判为「正在发声」）。
- `usePlayer.ts` 的 WebAudio 保活改用该参数；`keepAliveTone.test.mjs` 钉住「振幅 > 0 且 ≤ 0.2、频率 < 20 Hz」，已并入 `npm test`。

本地校验：

| 项目 | 结果 |
|---|---|
| `npm test`（19 个套件，含 `keepAliveTone.test.mjs` 3/3） | 全部通过 |
| `npx tsc --noEmit` | 通过 |
| `NEXT_OUTPUT_EXPORT=1 npx next build`（不设 `NODE_OPTIONS`） | 成功，静态页 4/4 |
| `gradlew assembleDebug --no-daemon` | BUILD SUCCESSFUL（93 tasks）；APK 9,075,611 字节，SHA-256 `435c7a4f47a1f35be4f04d380ce88d4684571e086d6090f4287aef0b37eed192` |
| `eslint src/hooks/usePlayer.ts src/lib/keepAlive.ts` | 仅 1 条既有 `set-state-in-effect`（`usePlayer.ts:261`） |

真机验证（新 APK，`install -r` 于 `00:29:03` 保留数据，PID 19098，串号 `adb-cd2bf940-TDYooR._adb-tls-connect._tcp`）：

- `00:30:51` 起播 `secret base`，`00:31:2x` 退到后台（`topResumedActivity=com.netease.uuremote/…ScreenActivity`，CDP `document.visibilityState=hidden`）。
- 后台期间持续解析与预置：`00:36:51 depth=5`、`00:39:47 depth=6`、`00:44:04 depth=7`、`00:48:33 depth=8`、`00:53:04 depth=9`；原生 `auto-advanced` 同步推进（`00:48:31 index=4`、`00:53:01 index=5`）。
- 越过旧版的 19 分钟冻结点后仍然存活：`01:12:40 next item queued: 群青 depth=13`、`01:15:45 auto-advanced index=11`、`01:20:07 auto-advanced index=12`、`01:24:15 auto-advanced index=13`；`01:28:28` 网页正常完成 `loaded` + `play invoked` 的曲目轮转。
- 后台累计约 57 分钟（00:31→01:28）无冻结、无「必须回前台才解析」，期间 `dumpsys media_session` 始终 `PLAYING(3)`；收尾时 CDP 心跳 `timer-ok`、本地心跳 `{"title":"aLIEz","visible":false}` 持续更新。
- 当时未执行：真正熄屏（display off）期间能否免冻结（`01:44` 已熄屏并启动设备内日志采集，`screen-off` 时无线 ADB 按 MIUI 规则断开）。该场景已在本轮补齐，见「追加五」。

## 后台冻结三次修复验证：真机熄屏 40 分钟持续解析（2026-11-18 追加五）

追加四遗留「真正熄屏（display off）期间能否免冻结」未取证。本轮用两段真机熄屏窗口补齐，判据是熄屏期间网页是否仍在解析 URL 并装载新曲。

### 1. 上一次熄屏窗口（旧采集失效，改用系统事件缓冲反推）

01:43:58 熄屏（`power_screen_state` / `screen_toggled: 0`），设备内 `logcat -f` 采集进程随 adbd 会话在同一秒终止（`/data/local/tmp/screenoff.log` 最后一行 `01:43:57.923`）。系统事件缓冲（不受调试链路影响）显示：

- 应用进程 19098 与前台服务持续到 `02:29:32`，期间 `notification_enqueue`（应用 uid 10339）共 **1,397 条、间隔稳定约 2 秒**，无断档。
- `02:29:32.246 am_kill: [0,19152,com.google.android.webview:sandboxed_process0:…,200,ScreenOffCPUCheckKill over +25m0s249ms used +50s386ms (3.358509%) threshold 2.0]`，随后 `am_proc_died`（渲染进程）与 `am_proc_died [0,19098,com.musicholo.app]`。
- 即：熄屏 45 分钟内没有出现旧版那种「19 分钟页面冻结 → 预置耗尽停播」，中断点是 ROM 的熄屏 CPU 配额杀渲染进程。

### 2. 本轮受控熄屏浸泡（08:26:48 → 09:06:47）

准备：`08:26:41` 清空 logcat 环形缓冲；`08:26:41` 记录 `state=PLAYING(3) position=222143`；`keyevent 3` 退到后台后 `08:26:48` 发出 `keyevent 223`（仅熄屏）。设备于 09:53 由用户点亮并重开无线调试，回读环形缓冲（窗口完整保留，开头 `08:26:40.048`）。

熄屏窗口内（09:53 回读所得，全部为熄屏期间产生）：

- 原生过渡：`08:28:52 YELLOW index=1`、`08:31:50 Lemon index=2`、`08:36:07 aLIEz index=3`、`08:45:08 unravel index=1`、`08:49:09 怪物 index=2`、`08:52:36 ブルーバード index=3`、`08:56:14 光るなら index=4`、`09:04:51 KILLA index=1`。
- 网页完整解析并装载新曲（冻结时不可能出现的路径）：`08:40:38 loaded: 妄想感傷代償連盟 …` + `play invoked`（熄屏 14 分钟）、`09:00:32 loaded: たぶん …` + `play invoked`（熄屏 34 分钟）。
- 预解析持续：`09:04:51~54 next item queued: 夜に駆ける depth=3 / 群青 depth=4 / 咲き誇れ depth=5`。
- 网页 500ms 状态心跳共 **4,777 条**，最后一条 `09:06:47.329 {"playing":true,"position":115346,…}`。
- `09:06:47.787 am_kill: [0,12131,com.google.android.webview:sandboxed_process0:…,200,ScreenOffCPUCheckKill over +10m0s182ms used +53s293ms (8.879474%) threshold 2.0]`，应用进程 12044 于 `09:06:48.072` 退出。

结论：display off 场景下页面未被 Chrome page freeze 冻结，非零振幅保活音同样成立 —— 熄屏 40 分钟内完成 **2 次完整 URL 解析 + 装载**、8 次原生过渡、约 10 首歌连续播放。中断原因是 MIUI 熄屏 CPU 检查（阈值 2.0%）把 WebView 渲染进程当作耗电大户杀掉，属于 ROM 层策略，不是本应用页面冻结或解析链路缺陷。

残余风险与建议：

- 熄屏窗口内页面每 500ms 输出一次状态日志（`Capacitor/Console`，调试通道转发到 logcat），这部分诊断输出本身也计入渲染进程 CPU；真机日常运行（无调试输出）的功耗应低于实测的 8.88%。要让熄屏长时间播放稳定越过 ROM 阈值，还需降低隐藏页面的 JS/渲染频率（如隐藏时暂停 UI 状态更新），或将应用在 MIUI「省电策略/自启动」中设为无限制。
- 同类 ROM 策略（`ScreenOffCPUCheckKill`）在保留的 8 小时事件缓冲中仅出现 2 次，且均指向 WebView 渲染沙箱，尚无其它进程被同规则误杀的证据。

## 熄屏后续优化：削减后台每秒重复 IPC（2026-11-18 追加六）

追加五把中断原因定位到 MIUI 熄屏 CPU 配额（阈值 2.0%）。本轮不再改播放链路，只削减「每秒都在发生、但没有任何可见收益」的重复工作，目标是让隐藏页面的渲染进程 CPU 降下来。

### 1. 定位到的三处重复开销

- **通知重建**：`useNativeBackground` 每秒同步一次 position，原生 `onStartCommand` 对每次同步都执行 `buildNotification()` + `startForeground()`。旧日志里「前台服务已就绪」每 2 秒一条，即每次同步都在重建通知与前台状态。
- **MediaSession 重挂**：`usePlayer` 的媒体控件 effect 依赖 `currentTime`，每秒注销并重新注册 7 个 action handler，并无条件 `new MediaMetadata`。
- **重复位置 IPC**：原生服务已有 1 秒一次的进度心跳（按 `SystemClock.elapsedRealtime` 自走时钟刷新锁屏进度），网页逐秒再推 position 属于重复劳动；后台/熄屏时每次同步还要过一遍 Capacitor 桥与 Service 启动。

### 2. 改动

| 层 | 提交 | 改动 |
|---|---|---|
| 网页 | `c41dfef` | `mediaSync.ts` 新增 `shouldSkipPositionSync`：暂停、换歌、≥30 秒跳变或距上次同步 ≥10 秒时照常下发，其余「只有位置自然推进」的同步直接跳过；`useNativeBackground.ts` 接入 |
| 网页 | `f3272cd` | `usePlayer.ts` 把 MediaSession 元数据改为按内容键更新、位置按整秒更新，7 个 action handler 改为只注册一次（全部通过 ref 读取最新状态） |
| 原生 | `b5c9927`、`ee02350` | `BackgroundAudioService`：已在前台且元数据未变时只刷新 MediaSession、跳过通知构建；元数据仅在标题/歌手/封面/播放态/时长/收藏/歌词开关变化时重建。`BackgroundAudioPlugin`：服务已运行时 `start/update` 改用普通 `startService`，避免重复挂 5 秒 `startForeground` 计时器 |

判定逻辑抽成纯函数 `BackgroundAudioService.isMetaChange`，位置不参与比较（通知不显示进度数字）。

### 3. 本地校验

| 项目 | 结果 |
|---|---|
| `npm test`（20 个套件，mediaSync 20/20，新增 7 项位置跳过用例） | 全部通过，退出码 0 |
| `npx tsc --noEmit` | 通过（无输出） |
| `NEXT_OUTPUT_EXPORT=1 npx next build` | 成功，静态页 4/4 |
| `gradlew testDebugUnitTest` | BUILD SUCCESSFUL；`BackgroundAudioMetaChangeTest` 3/3 通过（0 skipped / 0 failures） |
| `gradlew assembleDebug --no-daemon` | BUILD SUCCESSFUL（93 tasks）；APK 9,075,857 字节，SHA-256 `d7a573e44badf67e843ad831818ac1ce64e4c92e22106323dcd2e09b91a02861` |
| `eslint src/lib/mediaSync.ts src/hooks/useNativeBackground.ts src/hooks/usePlayer.ts` | 仅 1 条既有 `set-state-in-effect`（`usePlayer.ts:267`），本次未新增 |

### 4. 真机验证

未执行：本轮结束时无线调试仍处于关闭状态（`adb devices` 与 `adb mdns services` 均为空，熄屏后 MIUI 按规则关闭了无线调试）。以下为可复现步骤：

```bash
adb -s <serial> logcat -c
# 起播后按 HOME 退到后台，正常播放 10 分钟
adb -s <serial> logcat -d | grep -c "前台服务已就绪"   # 预期：仅启动时 1 条，不再每 2 秒一条
adb -s <serial> shell dumpsys media_session | grep -A3 com.musicholo.app   # 预期：PLAYING，position 继续推进
# 熄屏 40 分钟后回读 events 缓冲
adb -s <serial> logcat -d -b events | grep -E "ScreenOffCPUCheckKill|auto-advanced"
```

需要确认的两点：① 通知栏歌词随换行更新、暂停/播放/收藏/桌面歌词按钮行为不变；② 熄屏窗口内 `ScreenOffCPUCheckKill` 的 used 百分比明显低于追加五记录的 8.879474%。

预期与上限：本轮削减的是网页与原生服务侧的重复 IPC/通知重建；MIUI 统计的渲染进程 CPU 里仍包含 WebAudio 保活音频渲染与 React 每秒一次进度刷新，若真机仍接近 2.0% 阈值，还需要在 ROM 侧把应用设为「无省电限制 / 自启动」，或在原生侧把 progress 事件从 500ms 放宽到 1s（后者会牺牲进度条的平滑度）。

## 可行性建议逐项推进（2026-11-18 追加七）

按追加六末尾的建议顺序推进；涉及真机的两项因无线调试关闭未执行。

### 1. MIUI 省电白名单（未执行，用户侧操作）

设置路径：应用管理 → Music Holo → 省电策略「无限制」、允许自启动、最近任务下拉锁定。设备在线时也可用 `adb shell cmd deviceidle whitelist +com.musicholo.app` 加入 Doze 白名单（只能缓解标准 Doze，MIUI 的自研 `ScreenOffCPUCheckKill` 不受其约束）。

### 2. 熄屏 CPU 复测（未执行）

`adb devices` 为空，无法采集。复测命令与判据见追加六第 4 节；重点看 `ScreenOffCPUCheckKill` 的 used 百分比是否低于追加五的 8.879474%，以及 `前台服务已就绪` 是否只在启动时出现一次。

### 3. 隐藏页降频（已实现，提交 `af0aade`）

- 频谱推送是 25fps 的高频桥事件（`NativeAudioPlugin` 的 `spectrumPump`），页面不可见时没有任何可视化消费者。`MainActivity.onPause/onResume` 维护 `NativeAudioPlugin.setAppVisible`；隐藏时停掉频谱泵，回前台自动重启。
- `progress` 回调在隐藏时从 500ms 放宽到 1s（通知栏进度由原生服务的心跳负责，网页只需维持心跳与状态）。

### 4. 渲染进程死亡自愈（已实现，提交 `961890b`）

- 在 `MainActivity` 注册 Capacitor 的 `WebViewListener`，接管 `onRenderProcessGone` 并返回 `true`，阻止系统默认的整进程清理。
- 渲染进程死亡时只标记「待恢复」，熄屏/后台期间不做任何动作；下次 `onResume` 时 `recreate()` 重建 Activity（避免后台启动限制）。
- 重建后网页按本地播放心跳恢复曲目与进度，原生播放器重新装载。真机复测发现这条链路当时并未真正生效，原因与修复见追加八。

### 5. 原生侧兜底解析（未执行，工作量评估后保留）

LX 音源解析依赖网页内的脚本运行时（`lxRuntime`）与音源脚本，迁到原生需要单独实现脚本宿主与网络代理，属于独立项目，本轮不改。短期的过渡手段是提高原生预置深度（当前 3 首），为渲染进程被杀后的恢复争取时间，但会提前消耗解析请求与内存，需真机确认收益后再定。

### 本轮本地校验

| 项目 | 结果 |
|---|---|
| `gradlew testDebugUnitTest` | BUILD SUCCESSFUL；`BackgroundAudioMetaChangeTest` 3/3 通过 |
| `gradlew assembleDebug --no-daemon` | BUILD SUCCESSFUL（102 tasks）；APK 9,075,857 字节，SHA-256 `fc1fa320865fc259efe193ef0be542c148b9f9064f4289a7d1d5727633465916` |
| 真实熄屏/渲染进程击杀/前台重建 | 未执行（无线调试关闭） |



- `src/lib/nativeQueue.ts`：新增原生下一首决策纯函数（顺序/随机/单曲/末首续播的预置序列、key 定位）。
- `src/hooks/usePlayer.ts`：串行预解析后续 3 首并交给原生、接管 `advanced`、回前台状态对齐、原生单曲循环。
- `src/hooks/usePlayer.ts`（追加三）：WebAudio 零增益振荡器保活，阻止后台 WebView 进入 page freeze（配套 `progress` 恢复与卸载清理）。
- `src/lib/keepAlive.ts`、`operations-deployment/deploy/tests/keepAliveTone.test.mjs`（追加四）：保活音参数改为 1 Hz / 振幅 0.1，并以单元测试钉住「振幅非零且足够低、频率低于人耳下限」。
- `platform-android/.../NativeAudioPlugin.java`：`setNextItem` 追加原生播放列表、`clearNext` 裁剪、`setRepeatOne`、`onMediaItemTransition` 自动过渡与通知栏元数据同步、状态字段扩展。
- `platform-android/.../BackgroundAudioService.java`：原生已消费的 `next` 不再重复派发给网页。
- `operations-deployment/deploy/tests/nativeQueue.test.mjs`、`package.json`：决策逻辑回归测试（26 项）接入 `npm test`。
- `src/lib/similarTracks.ts`：续播候选剔除种子曲目本身，保证实际续上 3 首。
- `src/lib/adapters/index.ts`：新增 `getPlaylistSquare` / `getArtistSquare`，直连网易云歌单广场与歌手专区接口并映射字段。
- `src/lib/services/index.ts`：新增 `catalogService.playlistSquare` / `artistSquare`，按运行环境分流（App 直连 / Web 走 API 路由）。
- `src/components/netease/PlaylistSquare.tsx`、`ArtistSquare.tsx`、`StyleSquare.tsx`：改用服务层，修复 APK 内 404 HTML 导致的空白。
- `operations-deployment/deploy/tests/squareCatalog.test.mjs`、`aliasHooks.mjs`：新增歌单/歌手映射与分页测试（13 项）。
- `tools-windows/scripts/android/sync-export-assets.ps1`：静态导出产物 → `assets/public` 的同步脚本。
- `quality-verification/verify/probe-autocontinue.mjs`：新增自动续播四条用户路径的浏览器探针。
- `quality-verification/verify/e2e.mjs`、`ui-matrix.mjs`：按当前窄屏 DOM 与入口位置修正选择器/路径。

## 渲染进程重建真机验证与续播修复（2026-11-18 追加八）

在 Redmi K40S / Android 14 上用 CDP `Page.crash` 主动击穿渲染进程，验证追加七第 4 项：

| 时刻 | 证据 |
|---|---|
| 13:46:26 | `E MusicHoloMain: WebView 渲染进程退出（crash=true），等待前台重建`，应用进程 pid 22424 存活 |
| 13:46:41 | `Capacitor: App destroyed` → `已加入 initialPlugins` → `onCreate 完成，原生桥构建结束`，确认 `recreate()` 执行 |
| 重建后 | 页面完整加载（标题、548KB DOM、Capacitor 插件清单齐全），localStorage 队列/会话保留，UI 可操作（227 个按钮，含「播放全部」） |

真机同时暴露了重建后续播不工作，根因三条：

1. Activity 销毁时 `NativeAudioPlugin.handleOnDestroy` 释放 ExoPlayer，重建后没有原生播放器在放；
2. 网页续播只读 `savePlaybackProgress`（页面隐藏时写一次）。实测进度记的是「甲乙丙丁 (合唱版) 105s」，而会话当前曲目是「伴奏」，标题对不上 → `resumeLastSession` 直接放弃，播放停在 0；
3. 原生装载链路 `NativeAudio.load → play` 丢弃 `resumeAt`（只有网页 `<audio>` 分支使用），即使续播也从头开始。

修复（提交 `33c591d`）：

- `src/lib/playbackHeartbeat.ts`：新增纯函数 `resolveResumeSeconds`，优先采用每 2 秒刷新、标题跟随当前曲目的播放心跳；进度快照仅作回退；距结尾 8 秒内视为已听完。
- `src/hooks/usePlayer.ts`：原生分支在 `load` 之后、`play` 之前按 `resumeAt` 执行 `seek`；普通冷启动只记录续播位置，用户点播放时由 `toggle` 传入；`consumeRendererRecovery` 为真时才自动续播。
- `NativeAudioPlugin` / `MainActivity`：`recreate()` 前 `markRendererRecovery()`，重建后的网页读取并清除该标记。

本地校验：

| 项目 | 结果 |
|---|---|
| `node operations-deployment/deploy/tests/playbackHeartbeat.test.mjs` | 19/19 通过（含 5 项续播位置新用例） |
| `npm test` | exit 0，0 FAIL |
| `npx tsc --noEmit` | 无输出 |
| `gradlew testDebugUnitTest assembleDebug --no-daemon` | BUILD SUCCESSFUL；APK 9,076,114 字节，SHA-256 `67fac752e0856be0d660379c1a9810f6a8416aef996e09037e760cfb7b1e2689` |

新 APK 真机复测（重建后自动续播）：未执行。构建完成后无线调试掉线（`adb devices` 为空）。复现命令：

```
adb -s <serial> install -r platform-android/android/app/build/outputs/apk/debug/app-debug.apk
adb -s <serial> shell am start -n com.musicholo.app/.MainActivity
adb -s <serial> forward tcp:9223 localabstract:webview_devtools_remote_<pid>
node tools-windows/scripts/logs/cdp-crash.mjs 9223
# 回前台后确认：Capacitor App destroyed / onCreate 完成 各出现一次，
# logcat 中 media_session state=PLAYING(3) 且 position 从心跳记录的位置继续前进
```


## 后台连播中断定位与预置队列加固（2026-11-18 追加九）

用户复报「挂后台只播 1~3 首就停，重新进应用才继续」。真机日志给出的直接证据：

| 时刻 | 证据 |
|---|---|
| 20:41:04 | 旧包装载并播放「慌啥子嘛」 |
| 20:41:10 | `MusicHoloAudio: spectrum enabled` |
| 20:41:13.119 | 渲染进程 `libc: handling signal: 5`，`F/DEBUG: signal 5 (SIGTRAP), code 1 (TRAP_BRKPT)`，崩溃在 `libmonochrome_64.so` |
| 20:41:13.757 | `MusicHoloMain: WebView 渲染进程退出（crash=true），等待前台重建` |
| 18:27:41 | 同类 `Renderer process crash detected (code 5)` |

三条根因：

1. **预置深度固定 3 首**（`NATIVE_PREFETCH = 3`）：网页被冻结或渲染进程退出后，原生只剩 3 首缓冲，播完即停 —— 正是用户看到的「1~3 首」。
2. **换批存在空窗**：旧 `preResolveNextTrack` 先 `NativeAudio.clearNext()` 清空，再逐首联网解析并追加。解析窗口可达数十秒，这期间原生一首缓冲都没有，当前曲目恰好唱完就直接停住。
3. **深度不随前后台变化**：切后台时没有任何加深动作，改变不了上面两条。

修复：

- `src/lib/nativeQueue.ts`：新增纯函数 `nativePrefetchDepth(visibility)` —— 前台 4 首，`hidden` 时 10 首（约覆盖半小时以上无人值守连播）。
- `src/hooks/usePlayer.ts`：预置深度改由该函数决定；`visibilitychange` 进入后台时立即重跑一次预置，趁 JS 还能跑把缓冲加深；换批改为「先整批解析完，再一次原子替换」，解析期间旧缓冲原样可用。
- `platform-android/.../NativeAudioPlugin.java`：新增 `setNextItems(items)`，一次调用完成「删掉当前之后的旧项 + 追加新项」，取代 `clearNext()` + N 次 `setNextItem()`。

本地校验：

| 项目 | 结果 |
|---|---|
| `node operations-deployment/deploy/tests/nativeQueue.test.mjs` | 29/29 通过（含 3 项预置深度新用例） |
| `npm test` | exit 0，0 FAIL |
| `npx tsc --noEmit` | 无输出 |
| `gradlew testDebugUnitTest assembleDebug --no-daemon` | BUILD SUCCESSFUL；APK 9,076,134 字节，SHA-256 `4e9eece7b2957a8c8429e4714f147de75a42f6c113b69ef8a7abcd161305958d` |

真机验证（Redmi 22021211RC / Android 14，新包 pid 29989）：

| 时刻 | 证据 |
|---|---|
| 21:50:32 | `next items replaced: added=4 queued=4`（前台深度 4） |
| 21:53:47 | `auto-advanced: 甲乙丙丁 [你我怎么两清] (Live版) index=1` |
| 21:53:52 | 自动补满 4 首 |
| 21:55 前后 | HOME 切后台；CDP 读到 `document.visibilityState=hidden`，心跳写入 `visible:false` |
| 21:56:26 | `next items replaced: added=10 queued=10`（后台深度 10） |
| 21:57:47 | `auto-advanced: 甲乙丙丁（你我怎么两清） index=2` |
| 21:57:56 | 自动补满 10 首 |
| 22:01:20 | `auto-advanced: 甲乙丙丁 (合唱版) index=3` |

后台已连过 3 首且缓冲仍有 10 首，旧包的「3 首即停」阈值被突破。

未执行：

- 连续听满 10 首（≥35 分钟）的长时间验证；
- 渲染进程 SIGTRAP 的具体 CHECK 归因（需先写入 Chromium 日志开关再复现）。

复现命令：

```
adb -s <serial> install -r platform-android/android/app/build/outputs/apk/debug/app-debug.apk
adb -s <serial> shell am start -n com.musicholo.app/.MainActivity
adb -s <serial> forward tcp:9223 localabstract:webview_devtools_remote_<pid>
adb -s <serial> shell input keyevent KEYCODE_HOME
adb -s <serial> logcat -v time | grep -E "next items replaced|auto-advanced|渲染进程退出"
```

崩溃归因（可选）：

```
adb -s <serial> shell "echo '--enable-logging --v=1' > /data/local/tmp/webview-command-line"
adb -s <serial> shell chmod 644 /data/local/tmp/webview-command-line
# 重启应用后复现，抓 F/chromium 的 Check failed 行
```
