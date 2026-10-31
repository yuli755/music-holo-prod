# 播放进度条 Pointer Events 拖拽设计

## 目标

让 Android 触屏、鼠标和触控板均可拖拽播放进度，同时保持现有 Holo 视觉结构、键盘无障碍和原有 `player.seek()` 行为。

## 交互设计

- `pointerdown`：捕获指针、进入拖拽态、立即按指针位置更新预览；
- `pointermove`：仅拖拽态更新预览时间，不频繁调用播放器 seek，避免触屏拖动时音频反复跳转；
- `pointerup/pointercancel/lostpointercapture`：退出拖拽态并执行一次最终 `onSeek`；
- 普通点击：沿用 pointerdown/up 的最终定位；
- 键盘 ArrowLeft/ArrowRight：保留每次 5 秒定位；
- 无有效 duration 时不启动拖拽；
- 使用 `touch-action: none` 避免浏览器滚动手势抢占进度条；
- 保留 `aria-valuenow`，拖动期间按预览时间展示。

## 实现边界

仅修改播放器进度条交互，不改变 Media3、音源恢复、队列和视觉布局。通过 TypeScript、既有测试和真机触屏验收验证。
