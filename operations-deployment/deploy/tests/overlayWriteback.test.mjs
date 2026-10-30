/**
 * overlaySet: 回写解析单元测试（零依赖）
 *
 * 钉住「两端钳位同宽」约定（docs 12.x）：alpha 20~100、fontSize 10~40、
 * 色键必须在 FLOATING_COLOR_STYLES 表内；lock 键**刻意**不回写。
 */
import { DEFAULT_FLOATING_SETTINGS } from "../../../shared-web-app/src/lib/floatingLyric.ts";
import { applyOverlayWriteback, parseOverlaySetCommand } from "../../../shared-web-app/src/lib/overlayWriteback.ts";
import { check, finish } from "./harness.mjs";

console.log("applyOverlayWriteback —— 小窗→网页写回\n");

/* ---- 解析 ---- */
check("非 overlaySet 前缀 → null", parseOverlaySetCommand("seek:123"), null);
check(
  "键值对解析",
  parseOverlaySetCommand("overlaySet:alpha=55,color=crimson,fontSize=18"),
  { alpha: "55", color: "crimson", fontSize: "18" }
);

/* ---- 钳位（与原生 ALPHA_MIN=20 / ALPHA_MAX=100 同宽） ---- */
const F = DEFAULT_FLOATING_SETTINGS;
check("alpha=200 → 100", applyOverlayWriteback(F, "overlaySet:alpha=200").overlayAlpha, 100);
check("alpha=-5 → 20", applyOverlayWriteback(F, "overlaySet:alpha=-5").overlayAlpha, 20);
check("alpha=55.4 → 55（四舍五入）", applyOverlayWriteback(F, "overlaySet:alpha=55.4").overlayAlpha, 55);
check("fontSize=8 → 10", applyOverlayWriteback(F, "overlaySet:fontSize=8").fontSize, 10);
check("fontSize=40 → 40（双指缩放不被削）", applyOverlayWriteback(F, "overlaySet:fontSize=40").fontSize, 40);

/* ---- 色键白名单 + 忽略键 ---- */
check("color=crimson 命中色板", applyOverlayWriteback(F, "overlaySet:color=crimson").color, "crimson");
check("非法色键忽略 → null（无任何有效键）", applyOverlayWriteback(F, "overlaySet:color=bogus"), null);
check("lock 键刻意不回写", applyOverlayWriteback(F, "overlaySet:lock=true"), null);
check(
  "三键同发全部生效",
  (() => {
    const r = applyOverlayWriteback(F, "overlaySet:alpha=55,color=crimson,fontSize=18");
    return [r.overlayAlpha, r.color, r.fontSize];
  })(),
  [55, "crimson", 18]
);

/* ---- 幂等：同值回写不产生字段变化（调用方比对键不变 → 无回环） ---- */
check(
  "同值回写字段不变（幂等前提）",
  applyOverlayWriteback({ ...F, overlayAlpha: 42 }, "overlaySet:alpha=42").overlayAlpha,
  42
);

console.log("");
finish();
