# Music Holo P0 播放体验技术规格与进度

## 目标

建立稳定、低打扰的连续听歌链路：歌曲点击后快速反馈；音源失败自动恢复；切换音源保留进度、队列、音质和歌词状态；后台/锁屏播放可持续；每项能力有真机验收证据。

## 音源无感切换状态机

```text
PLAYING
  -> RECOVERING (媒体错误/卡顿)
  -> TRY_EMBEDDED_CANDIDATE
  -> TRY_ALTERNATE_SOURCE
  -> RETRY_CURRENT_WITH_RESUME
  -> PLAYING
  -> FAILED (全部候选耗尽)
```

约束：同一曲目恢复期间不清空队列，不改变播放模式，不丢失播放进度；默认只显示轻量 info Toast，全部失败才显示错误并执行自动跳过策略。

## 恢复策略

1. 解码错误：按设备能力降级音质后重试。
2. 解析结果自带候选 URL：逐个尝试，跳过已尝试 URL。
3. 候选耗尽：请求 alternate sources。
4. 播放卡顿：保留当前秒数，强制重新解析并从断点恢复。
5. 全部失败：记录失败曲目、提示用户、按节流策略自动下一首。

## 后台/锁屏验收矩阵

| 场景 | 预期 |
|---|---|
| 锁屏播放/暂停 | MediaSession 状态同步 |
| 通知栏上一首/下一首 | 队列正确切换 |
| App 退后台 | 播放不中断 |
| 短暂音频焦点丢失 | 降低音量或暂停 |
| 音频焦点恢复 | 按策略恢复 |
| 冷启动恢复 | 曲目、位置、队列可恢复 |

## 体验指标

- 播放失败恢复成功率目标 > 90%
- 音源切换进度损失目标 < 1 秒
- 核心按钮无响应率目标 < 0.5%
- 冷启动恢复成功率目标 > 98%

## 进度记录

- [x] 已完成核心按钮单击化、触控区域扩大与真机矩阵基础验收。
- [x] 已完成本地收藏、设置、登录授权交互验收。
- [x] 已有 `usePlayer` 媒体候选、降质、alternate、断点重连和自动跳过基础逻辑。
- [x] 增加音源恢复状态可观测性与统一测试入口。
- [ ] 验收媒体错误恢复与进度保持（代码与自动化决策已覆盖候选/降质/alternate/断点重连；公开直链解析保留多个已验证候选，alternate 按 URL 精确过滤；无线设备短暂上线并完成播放基线，但失效源恢复/进度保持尚未完成）。
- [x] 修复播放进度条无法拖拽（改为 Pointer Events，触屏与鼠标统一；`touch-action:none` 防止滚动抢占手势；保留键盘与 `aria-valuenow`）。
- [x] 原生播放失败接入候选源恢复链路（`NativeAudio` error 与 play 失败均逐个尝试候选，成功回到 `idle`，全部失败置 `failed`）。
- [x] 定位锁屏取证断连根因并提供替代方案（无线 ADB 在锁屏瞬间被 WiFi 省电切断，改用应用侧播放心跳 `src/lib/playbackHeartbeat.ts` 留痕，14 项单元测试覆盖）。
- [x] **真机验收：进度条拖拽与定位全链路通过**（2026-10-31 17:16，设备 22021211RC）。证据：按下 15% → `aria-valuenow=26`；拖到 60% → `aria-valuenow=107`（目标 107，填充同步到 60%）；松手 → logcat `seek to 107400ms`；释放后连续 5 次采样稳定为 `107`，不再回落。
- [x] **真机验收：播放心跳生效**（心跳记录 `{"title":"谁的错","positionSec":105,"wallClockMs":1793438830971,"visible":true}`）。
- [x] **真机验收：前台服务与通知**（`ServiceRecord{...BackgroundAudioService}`、`isForeground=true foregroundId=1001 types=00000002`、`Notification(channel=music_holo_playback ... category=transport actions=2 vis=PUBLIC)`）。
- [x] 修复 Capacitor 资源布局错误（`webDir` 为 `public`，但构建流程把导出产物放进 `assets/out`，导致 `assets/public/index.html` 缺失、WebView 固定报 `ERR_CONNECTION_REFUSED`；现已改为把导出产物复制为 `public` 再合并静态资源）。
- [ ] 验收后台/锁屏/音频焦点矩阵（已实证：2026-10-31 15:38 真机播放 `PLAYING`，position 由 7695ms 持续推进至 139249ms，证明前台播放连续；锁屏按键触发无线 ADB 断连，锁屏/通知栏/音频焦点仍需 USB 调试或心跳回读补齐）。
- [ ] 验收进度条触屏拖拽真机行为（修复已合并并构建进 APK，等待设备在线后在触屏上确认拖拽与释放定位）。
- [ ] 汇总最终 P0 回归报告（待设备恢复后按 `docs/plans/2026-10-31-p0-device-runbook.md` 补齐媒体错误、进度保持、锁屏/通知栏/音频焦点证据）。
