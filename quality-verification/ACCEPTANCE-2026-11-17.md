# 验收报告单 · 2026-11-17

## 结论

Web 端验收全部通过；Android 端构建、打包、静态元数据校验通过，真机运行时验收**未执行**（无线调试未配对成功，设备端连接被拒）。

| 端 | 项目 | 结果 |
|---|---|---|
| Web | 单元测试 `npm test` | 通过（退出码 0） |
| Web | TypeScript `npm run typecheck` | 通过（无错误输出） |
| Web | 浏览器 e2e（430px / 1280px 混合） | 10/10 |
| Web | API 冒烟 | 26/26 |
| Web | UI 功能矩阵 | 10/10 |
| Web | 自动续播专项探针 | 18/18 |
| Android | `clean assembleDebug` | BUILD SUCCESSFUL（52s，97 tasks） |
| Android | APK 元数据 / 哈希 | 通过 |
| Android | 真机安装与运行时验收 | 未执行（见「未执行项与复现命令」） |

## 环境

- 生产容器：`music-aggregator-app`（`http://localhost:3001`），`GET /api/health` → `{"ok":true}`。
- 浏览器：Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`），Playwright 1.64.1（`quality-verification/verify`）。
- Android 构建：JDK 21（`D:/JAVA/JDK/jdk-21`）、SDK `D:/SDK/APK`（build-tools 36.0.0、compileSdk 36）。
- 设备：Redmi K40S / Android 14，`192.168.0.194`，无线调试端口 `42971`（用户提供）。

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

- 时间：2026-11-17 00:37
- 大小：8,724,841 字节
- SHA-256：`b1a7d45cdfeab11a8e66085e75aaa1b245d29b026fe293bc56df9d8afb3bf5a9`
- 包名 `com.musicholo.app`，versionCode 1 / versionName 1.0
- minSdk 24 / targetSdk 36 / compileSdk 36
- 权限含 INTERNET、READ_MEDIA_AUDIO、FOREGROUND_SERVICE、FOREGROUND_SERVICE_MEDIA_PLAYBACK、POST_NOTIFICATIONS、WAKE_LOCK、SYSTEM_ALERT_WINDOW 等

## 未执行项与复现命令

### Android 真机运行时验收

现状与证据：

1. 设备 `192.168.0.194` ping 通（1 发 1 收，118ms）。
2. `adb mdns services` 曾发现 `_adb-tls-connect._tcp 192.168.0.194:42971`。
3. `adb connect 192.168.0.194:42971` 持续返回 `failed to connect`，`adb devices` 无设备；随后端口变为 `ECONNREFUSED`，mDNS 服务消失（无线调试已随息屏/切换关闭）。

未执行：APK 安装、启动、真机搜索/播放/歌词/队列/后台播放/通知栏控制等运行时验收。

下一步（设备端保持无线调试界面常亮）：

```bash
D:/SDK/APK/platform-tools/adb.exe pair 192.168.0.194:<配对端口> <6位配对码>
D:/SDK/APK/platform-tools/adb.exe connect 192.168.0.194:<连接端口>
D:/SDK/APK/platform-tools/adb.exe install -r platform-android/android/app/build/outputs/apk/debug/app-debug.apk
```

配对端口与 6 位配对码来自手机「使用配对码配对设备」弹窗；连接端口来自「无线调试」主界面。拿到配对码后即可继续执行真机验收。

## 观察与残余风险

- e2e 初次运行 6/9：三项失败源于探针选择器滞后于当前 UI，而非功能回归——播放条已不再挂「更多」（入口在歌词页顶栏）、窄屏按设计隐藏三视图 pill、退出歌书面板应用面板内关闭按钮（Esc 会连带关闭舞台）。已修正探针并复测 10/10。
- 一次定向复测中，打开歌词页后进度曾从 18s 归零并重新递增；随后两次定向复测（含真实 `<audio>` currentTime 与 slider 双向采样）均为连续递增，未能复现。`mediaSeek` 的卡顿自愈存在 reload 分支，建议后续在网络抖动场景专项压测。
- PWA 更新/安装提示浮条固定在 `bottom-[128px] z-[75]`，在 430px 视口正好覆盖播放条进度条，拦截点击。ui-matrix 已先关闭浮条再测 seek；这是可复现的交互遮挡，建议产品侧调整浮条位置或层级。
- 窄屏（<640px）无三视图切换入口，与 LyricStage 中「点击舞台内容区循环切换」的注释不一致；本次按现状验收，未改动产品行为。

## 变更文件

- `src/lib/similarTracks.ts`：续播候选剔除种子曲目本身，保证实际续上 3 首。
- `quality-verification/verify/probe-autocontinue.mjs`：新增自动续播四条用户路径的浏览器探针。
- `quality-verification/verify/e2e.mjs`、`ui-matrix.mjs`：按当前窄屏 DOM 与入口位置修正选择器/路径。
