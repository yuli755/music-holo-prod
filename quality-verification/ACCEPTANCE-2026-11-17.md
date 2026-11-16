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

## 变更文件

- `src/lib/similarTracks.ts`：续播候选剔除种子曲目本身，保证实际续上 3 首。
- `src/lib/adapters/index.ts`：新增 `getPlaylistSquare` / `getArtistSquare`，直连网易云歌单广场与歌手专区接口并映射字段。
- `src/lib/services/index.ts`：新增 `catalogService.playlistSquare` / `artistSquare`，按运行环境分流（App 直连 / Web 走 API 路由）。
- `src/components/netease/PlaylistSquare.tsx`、`ArtistSquare.tsx`、`StyleSquare.tsx`：改用服务层，修复 APK 内 404 HTML 导致的空白。
- `operations-deployment/deploy/tests/squareCatalog.test.mjs`、`aliasHooks.mjs`：新增歌单/歌手映射与分页测试（13 项）。
- `tools-windows/scripts/android/sync-export-assets.ps1`：静态导出产物 → `assets/public` 的同步脚本。
- `quality-verification/verify/probe-autocontinue.mjs`：新增自动续播四条用户路径的浏览器探针。
- `quality-verification/verify/e2e.mjs`、`ui-matrix.mjs`：按当前窄屏 DOM 与入口位置修正选择器/路径。
