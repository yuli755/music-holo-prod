/**
 * WebAudio 后台保活参数。
 *
 * 2026-11-17 首版用零增益振荡器保活，真机后台跑到 19 分钟页面仍被冻结：
 * 设备日志 23:54:08 显示 Chromium 的 AudioFocusDelegate 请求音频焦点后
 * 31ms 就放弃 —— 全零输出被判定为静音会话，页面随之失去豁免。
 * Chromium 按**输出功率**判定「是否在发声」，振幅为 0 等于没发声。
 *
 * 1 Hz 低于人耳下限（20 Hz），物理上听不见；0.1 的振幅功率约 -20 dBFS，
 * 足够被判定为「正在发声」，从而让隐藏页面免于 page freeze。
 * 这个上限由单元测试锁死，勿改回 0。
 */
export const KEEP_ALIVE_FREQUENCY_HZ = 1;
export const KEEP_ALIVE_GAIN = 0.1;
