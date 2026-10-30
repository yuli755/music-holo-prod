import {
  FLOATING_COLOR_STYLES,
  type FloatingLyricColor,
  type FloatingLyricSettings,
} from "./floatingLyric.ts";

/**
 * 悬浮窗设置面板 → 网页的写回解析（"overlaySet:alpha=55,color=cyan"）
 * ==================================================================
 * 原生小窗上的透明度/色板/A± 操作经 `ACTION_OVERLAY_SET` 回到网页，
 * 由 page.tsx 的 mediaCommand 处理器落进设置（单一事实源）。
 * 解析与钳位在这里做成纯函数：与原生 render() 的钳位宽度必须逐值一致
 * （alpha 20~100、fontSize 10~40、色键必须在色板表内），
 * 这类「两端钳位同宽」的约定靠单元测试钉死，不靠肉眼比对。
 *
 * 刻意**不**回写的键：lock（会话级锁定，见 docs 12.1——prefs 卡在
 * 锁定态会让小窗自己再也点不开）、bg/controls 等其余键忽略即安全。
 */

export const OVERLAY_SET_PREFIX = "overlaySet:";

/** 与原生 ALPHA_MIN / ALPHA_MAX 同宽 */
export const OVERLAY_ALPHA_MIN = 20;
export const OVERLAY_ALPHA_MAX = 100;
/** 与原生 render() 字号钳位同宽（双指缩放 40 字回写也不会被削） */
export const OVERLAY_FONT_MIN = 10;
export const OVERLAY_FONT_MAX = 40;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/** "overlaySet:a=1,b=2" → { a:"1", b:"2" }；非该前缀返回 null */
export function parseOverlaySetCommand(command: string): Record<string, string> | null {
  if (!command.startsWith(OVERLAY_SET_PREFIX)) return null;
  const patch: Record<string, string> = {};
  for (const kv of command.slice(OVERLAY_SET_PREFIX.length).split(",")) {
    const i = kv.indexOf("=");
    if (i > 0) patch[kv.slice(0, i)] = kv.slice(i + 1);
  }
  return patch;
}

/**
 * 把回写命令合并进 floating 设置；无任何有效键时返回 null（= 无需保存，
 * 同值回写天然幂等：调用方 saveSettings 后推送比对键不变，不会形成回环）。
 */
export function applyOverlayWriteback(
  floating: FloatingLyricSettings,
  command: string
): FloatingLyricSettings | null {
  const patch = parseOverlaySetCommand(command);
  if (!patch) return null;
  const next = { ...floating };
  let touched = false;
  if (patch.alpha !== undefined) {
    const a = Number(patch.alpha);
    if (Number.isFinite(a)) {
      next.overlayAlpha = clamp(a, OVERLAY_ALPHA_MIN, OVERLAY_ALPHA_MAX);
      touched = true;
    }
  }
  if (patch.fontSize !== undefined) {
    const fs = Number(patch.fontSize);
    if (Number.isFinite(fs)) {
      next.fontSize = clamp(fs, OVERLAY_FONT_MIN, OVERLAY_FONT_MAX);
      touched = true;
    }
  }
  if (patch.color !== undefined && patch.color in FLOATING_COLOR_STYLES) {
    next.color = patch.color as FloatingLyricColor;
    touched = true;
  }
  return touched ? next : null;
}
