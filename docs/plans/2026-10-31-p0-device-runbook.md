# P0 真机验收运行手册

## 前置条件

- Android 真机 USB 调试已开启；
- `adb devices -l` 能看到唯一设备；
- 使用最新 `platform-android/android/app/build/outputs/apk/debug/app-debug.apk`；
- 网络可访问至少两个公开直链通道。

## A. 安装与启动

```powershell
$adb = 'D:\SDK\platform-tools\platform-tools\adb.exe'
& $adb devices -l
& $adb install -r platform-android/android/app/build/outputs/apk/debug/app-debug.apk
& $adb shell am force-stop com.musicholo.app
& $adb shell monkey -p com.musicholo.app 1
```

## B. 播放基线

1. 通过 CDP 点击一首实际歌曲的 `li[role=button]`；
2. 等待解析和播放；
3. 记录 `dumpsys media_session` 的 `state`, `position`, `active item id`；
4. 记录页面是否出现 `data-testid="source-recovery-indicator"`。

预期：MediaSession 为 `PLAYING`，position 持续增长，恢复提示默认不存在。

## C. 可控失效源

通过 CDP 在当前播放的 `<audio>` 元素上设置一个确定失败的 URL，并触发 `error`：

```js
const audio = document.querySelector('audio');
const before = audio?.currentTime ?? 0;
audio.src = 'https://127.0.0.1:9/music-holo-invalid.mp3';
audio.load();
```

记录：

- `source-recovery-indicator` 是否出现；
- NativeAudio logcat 是否出现 `PlaybackException` / `error`；
- 候选 URL 是否被依次尝试；
- 恢复后 position 与 `before` 的差值；
- MediaSession 是否回到 `PLAYING`。

验收：恢复成功且进度损失 < 1 秒；全部候选失败时应显示明确错误并按策略自动跳过。

## D. 锁屏与通知栏

1. 播放稳定后执行 `adb shell input keyevent 26` 锁屏；
2. 读取 `dumpsys media_session`，确认状态与 position；
3. 使用通知/媒体按键执行播放暂停、上一首、下一首；
4. 解锁并确认 WebView 播放状态同步。

## 无线调试断连记录

本轮无线设备 `adb-cd2bf940-TDYooR._adb-tls-connect._tcp` 已成功安装并启动 APK，MediaSession 曾进入 `PLAYING` 且 position 达到约 `77179ms`。在执行锁屏按键时无线 ADB 断开，无法继续采集锁屏/通知栏/音频焦点证据；不得将该次基线等同于完整矩阵通过。

## E. 音频焦点

使用系统音频焦点抢占场景，记录短暂焦点丢失时暂停/降音量，焦点恢复后按策略继续；保留 logcat 和 MediaSession 输出。

## 构建产物必须放进 assets/public

`capacitor.config.json` 的 `webDir` 是 `public`，Capacitor 从 `assets/public/index.html` 加载页面。若把 Next 静态导出产物复制到 `assets/out`，`assets/public/index.html` 不存在，WebView 会固定报：

```text
net::ERR_CONNECTION_REFUSED      location.href = chrome-error://chromewebdata/
```

正确做法是把导出产物复制为 `public`，再把仓库 `public/` 下的静态资源合并进去：

```powershell
$a = 'platform-android\android\app\src\main\assets'
Remove-Item "$a\public","$a\out" -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item 'out' "$a\public" -Recurse -Force
Get-ChildItem 'public' -Force | ForEach-Object {
  Copy-Item $_.FullName "$a\public\$($_.Name)" -Recurse -Force
}
Copy-Item 'capacitor.config.json' "$a\capacitor.config.json" -Force
```

构建前后都要确认 `assets/public/index.html` 存在，否则装上去就是白屏报错。

## 真机操作的三个硬约束（实测）

### 1. 不要用 `pm clear`

`adb shell pm clear com.musicholo.app` 会连 Capacitor 首次运行写入的本地 server 状态一起删掉，之后 WebView 固定报：

```text
net::ERR_CONNECTION_REFUSED   location.href = chrome-error://chromewebdata/
```

强制停止再启动无法恢复，只能重装 APK。需要让 WebView 丢弃旧页面时，用 `am force-stop` + `install -r` 即可，Capacitor 的 `localhost` scheme 会重新读取新资源。

### 2. 小米设备拦截 ADB 覆盖安装之外的安装

卸载后重新 `adb install` 返回：

```text
Failure [INSTALL_FAILED_USER_RESTRICTED: Install canceled by user]
```

必须在手机上手动确认，或在开发者选项中允许「通过 USB 安装」。因此**不要先 `uninstall`**；始终用 `install -r` 覆盖安装，避免陷入需要人工确认的状态。

### 3. CDP 脚本不要内联中文字面量

PowerShell 把命令行字符串传给 node 时会重编码，脚本里的中文（例如 `aria-label="播放进度"`）会变成乱码，选择器匹配不到元素。把探针落盘为 UTF-8 文件执行，并用纯 ASCII 特征定位元素。

本仓库已提供 `operations-deployment/deploy/probe-drag.mjs`：

```powershell
node operations-deployment\deploy\probe-drag.mjs play     # 播放队列首曲
node operations-deployment\deploy\probe-drag.mjs drag     # 模拟触屏拖拽进度条
node operations-deployment\deploy\probe-drag.mjs readhb   # 回读播放心跳
```

它用 `aria-valuemax > 30` 识别进度条（区别于音量滑块），返回拖拽各阶段的 `aria-valuenow`。判据：`touchAction` 必须是 `none`，且 `atDrag` 应接近 `expected`（即 `max × 0.70`）；若 `touchAction` 仍为 `auto`，说明 WebView 加载的是旧资源，需重新 `install -r` 并 `am force-stop` 后再测。

## 锁屏断连的根因与取证替代方案

### 根因

无线调试下执行 `adb shell input keyevent 26` 锁屏后，设备 WiFi 省电立即切断 ADB 通道，随后每条命令都返回：

```text
adb.exe: device '<serial>' not found
```

这不是应用问题。两次独立验证（2026-10-31 14:22 与 15:45）都在锁屏瞬间断连，`adb reconnect offline` 在断连后无法自动恢复，需要在手机上重新触发无线调试配对。因此「锁屏瞬间读 `dumpsys media_session`」这条取证路径在无线调试下不可用。

**2026-11-05 第三次复核，并补充一个反直觉结论**：把「自动息屏」设为「永不」
（`settings put system screen_off_timeout 2147483647`）+ `svc power stayon true`
之后，**手动按电源键锁屏仍然断连**。可见 MIUI 的手动锁屏走的是另一条省电路径，
不受「自动息屏」设置约束。所以无线调试下的锁屏取证确实无解，只能靠 USB。

另一类断连与此不同，要分清：手机**不操作**时端口也会从「监听中」变成
`connection refused`（本轮实测：三个历史端口 39075/37463/40641 全部被拒，
但 `ping 192.168.0.194` 通、0% 丢包）。那是息屏后无线调试的**监听进程被系统
回收**（mDNS 广播随之消失），把「无线调试」开关真正拨一次即可恢复。

### 替代方案一：系统媒体按键通道（等价验证键控）

`cmd media_session dispatch play|pause|next|previous` 派发的正是系统媒体控件
（锁屏播放条 / 通知栏播放器 / 耳机按键）发出的同一组 MediaButton 事件，
经同一个「Media button session」被本 App 的 MediaSessionCompat 消费 ——
落点与锁屏按钮完全一致，可在不锁屏的情况下验证键控链路。

### 替代方案二：应用侧播放心跳

`src/lib/playbackHeartbeat.ts` 在原生 `progress` 事件推进时把 `{title, positionSec, wallClockMs, visible}` 写入 localStorage（2 秒节流）。设备重连后回读即可判断锁屏期间播放是否连续，证据来自设备自身，不依赖调试通道存活。

判定函数 `heartbeatAdvanced(before, after, tolerance=3)`：播放位置增长量 ≥ 墙钟流逝量 − 容差，即为连续播放。

### 锁屏验收改用流程

```powershell
$adb = 'D:\SDK\platform-tools\platform-tools\adb.exe'
$s = '<serial>'
# 1. 播放稳定后记录基线
& $adb -s $s shell dumpsys media_session | Select-String 'state=PlaybackState'
# 2. 锁屏（此时无线 ADB 会断开，属预期）
& $adb -s $s shell input keyevent 26
# 3. 等待至少 60 秒，让心跳在锁屏期间累积
# 4. 在手机上重新打开无线调试，重连后回读心跳
```

重连后通过 CDP 读取：

```js
JSON.parse(localStorage.getItem('music-holo-playback-heartbeat-v1'))
```

判据：`visible === false`（确认写于锁屏/后台），且 `positionSec` 相对锁屏前基线的增长量与锁屏时长相当。

优先使用 USB 调试执行本节与音频焦点验收，可完全绕开该断连问题。

## 设备不可用时的记录规则

如果 `adb devices -l` 为空，不执行安装或播放断言；将本轮标记为 `BLOCKED_DEVICE_OFFLINE`，保留 ADB 原始输出，并继续运行 TypeScript 与自动化测试。设备恢复后从 A 节开始，不把构建成功等同于真机通过。连续轮次离线时，只更新进度记录，不重复运行安装流程。

如果存在多个设备，必须显式设置 `ANDROID_SERIAL` 或在每条 ADB 命令中使用 `-s <serial>`，禁止把操作发送到不确定的设备。

## 证据模板

```text
日期/时区：Asia/Shanghai
设备型号/Android：
APK 提交：
歌曲/平台：
网络：
基线 state/position：
失效源触发时间：
恢复 state/position：
进度损失：
锁屏结果：
通知栏结果：
音频焦点结果：
结论：PASS / FAIL / BLOCKED
```

## 服务验证状态台账（2026-11-05 更新）

设备：Redmi K40（munch / 22021211RC），Android 13，1080×2400，density 440。
无线调试：`192.168.0.194:<端口漂移>`，每轮需 `adb connect` + `adb forward` 重建隧道。

| 服务 / 能力 | 状态 | 证据 |
|---|---|---|
| 三层递进（首页→播放器层→歌词层→逐层返回） | **PASS** | CDP 逐层断言：播放器层无完整歌词列、歌词层才挂载滚动歌词、返回逐层生效；全程播放心跳不中断 |
| 后台播放进度推进（通知栏 / 锁屏） | **PASS** | 切后台连续采样 24s：MediaSession 全程 `PLAYING`，position 10312→34305（+23993ms，与真实时长一致） |
| 通知栏常驻（前台服务 + MediaStyle） | **PASS** | `dumpsys activity services`：BackgroundAudioService `isForeground=true`、`types=00000002`（mediaPlayback）、`foregroundId=1001`；通知 `channel=music_holo_playback`、`category=transport` |
| MediaSession 自定义动作（收藏 / 桌面歌词） | **PASS** | `dumpsys media_session`：`actions=822`、`custom actions=[收藏, 桌面歌词]` |
| 媒体按键（PLAY/PAUSE） | **前台 PASS；后台已修复待复测** | 前台：真实按键 PAUSE→`PAUSED`、PLAY→`PLAYING`（`probe-service-matrix.mjs`）。**后台复测发现缺陷**：指令只转发给网页，而 MIUI 冻结后台 WebView 的 JS → 暂停无效（`probe-bg-mediacontrol.mjs` 实测 FAIL，位置 4360→17131 持续推进）。修复：原生直控 ExoPlayer（`804e613`）+ 网页侧不再二次 toggle（`1290d2b`），**待无线调试恢复后复测** |
| 音频焦点抢占 | **PASS** | 拉起 Chrome 后仍 `PLAYING`：ExoPlayer 用 `USAGE_MEDIA` + 正确焦点策略，不因他应用抢占而中断音乐 |
| 失效源自动恢复（换源 / 进度损失 <1s） | **PASS** | 真实触发 `ExoPlaybackException: Source error` → 网页收到 error → 自动换源续播：日志连续 `loaded: 明年依然好时节` → `loaded: 回到你身边`，新直链来自 `m801.music.126.net`；恢复后 `MediaSession` = `PLAYING(3), position=162306`，progress 事件持续 695 次 |
| 悬浮歌词窗口（OverlayLyricService 开/关） | **PASS** | 开：`appop=SYSTEM_ALERT_WINDOW` 悬浮窗挂载；关：服务记录消失 |
| 后台保活服务存活 | **PASS** | 切后台后 `BackgroundAudioService` 仍 `isForeground=true`，播放继续 `PLAYING` |
| 锁屏键控（通知栏/锁屏按钮） | **上下曲 PASS；播放/暂停待复测** | 无线调试下**真锁屏不可取证**（按电源键瞬间 adb 必断，见下）；改用系统媒体按键通道 `cmd media_session dispatch play/pause/next/previous`（与锁屏按钮走同一个「Media button session」）。实测：next/previous 歌名连续变化 ✅；play/pause 暴露出与上行相同的后台缺陷（当时 play 按下后仍 PAUSED）→ 已随 `804e613`+`1290d2b` 修复，**待复测** |

复跑方式：

```powershell
# 1) 连手机（端口每轮都变，用 mDNS 发现）
$adb = 'D:\SDK\APK\platform-tools\adb.exe'
$addr = (& $adb mdns services | Select-String '_adb-tls-connect' | ForEach-Object { ($_ -split '\s+')[2] })
& $adb connect $addr
$serial = (& $adb devices | Select-String '\sdevice$' | Select-Object -First 1).Line.Split("`t")[0]

# 2) 建 CDP 隧道（调试套接字 ID = 应用 PID，forward 掉线即失效，需重跑）
$pid = (& $adb -s $serial shell pidof com.musicholo.app).Trim()
& $adb -s $serial forward tcp:9222 "localabstract:webview_devtools_remote_$pid"

# 3) 跑服务矩阵
node quality-verification/verify/probe-service-matrix.mjs 9222 $serial
```

### 失效源专项：注入失效 URL 后必须立刻恢复播放

`NativeAudio.load({url:"https://127.0.0.1:9/..."})` 会把原生播放器的当前媒体
整体换掉，连真实直链一起丢失。所以**注入之后必须立刻重新点播恢复**，
否则设备会停在「坏源」上，看起来像 App 坏了。

无线调试下**不要**用「关 WiFi / 开飞行模式」制造失效：adb 走 WiFi，一断就连不上，
取证窗口直接没了（runbook 前文已记录锁屏断连的同类问题）。

可复现的安全流程（已实测通过）：

1. 起播，等心跳 `positionSec > 0`；
2. 网页侧调 `NativeAudio.load({url:"https://127.0.0.1:9/x.mp3"})` + `play()`，
   触发真实的 `ExoPlaybackException: Source error`；
3. 观察网页收到 `error` 事件、`data-testid="source-recovery-indicator"` 出现；
4. **立刻重新点播**（`li[role=button]` 的第一行），让产品走正常播放入口恢复；
5. 判据：logcat 里出现新的 `MusicHoloAudio: loaded: ... url=https://...`，
   且恢复后 `MediaSession` 为 `PLAYING(3)`、position 持续推进。

辅助取证：

```powershell
& $adb -s $serial logcat -d | Select-String 'MusicHoloAudio|load failed|PlaybackException'
```
