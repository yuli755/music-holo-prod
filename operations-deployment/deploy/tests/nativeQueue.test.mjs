/**
 * 原生预置下一首的决策函数。
 *
 * 背景（2026-11-17 真机故障）：队列推进原先完全依赖 WebView 的 ended 回调，
 * 息屏/后台 JS 被冻结后 ended 没人处理，播 1~3 首就停。修复方案是网页
 * 预先解析下一首并交给原生 ExoPlayer，由原生在 STATE_ENDED 时直接推进。
 * 这里锁定「下一首选谁」的纯逻辑，避免回归。
 */

import { register } from "node:module";
import { check, finish } from "./harness.mjs";

register(new URL("./aliasHooks.mjs", import.meta.url));

const { pickNativeNextIndex, pickNativeNextIndices, findTrackByKey, nativePrefetchDepth, needsTailPrefetch } = await import("../../../src/lib/nativeQueue.ts");

console.log("订单模式");

check("中间曲目取顺序下一首", pickNativeNextIndex({ mode: "order", index: 0, length: 3, autoContinue: true }), 1);
check("倒数第二首取最后一首", pickNativeNextIndex({ mode: "order", index: 1, length: 3, autoContinue: true }), 2);
check(
  "末首开启自动续播时不预置（交给相似续播）",
  pickNativeNextIndex({ mode: "order", index: 2, length: 3, autoContinue: true }),
  null
);
check(
  "末首关闭自动续播时循环回第一首",
  pickNativeNextIndex({ mode: "order", index: 2, length: 3, autoContinue: false }),
  0
);
check("单曲队列末首仍交给相似续播", pickNativeNextIndex({ mode: "order", index: 0, length: 1, autoContinue: true }), null);
check(
  "单曲队列关闭续播时回环到自身",
  pickNativeNextIndex({ mode: "order", index: 0, length: 1, autoContinue: false }),
  0
);

console.log("随机模式");

const shuffled = pickNativeNextIndex({
  mode: "shuffle",
  index: 1,
  length: 10,
  autoContinue: true,
  rand: () => 0.35,
});
check("随机下一首在范围内", shuffled !== null && shuffled >= 0 && shuffled < 10, true);
check("随机下一首不等于当前曲目", shuffled === 1, false);
check("随机模式单曲队列仍预置自身", pickNativeNextIndex({ mode: "shuffle", index: 0, length: 1, autoContinue: true }), 0);
let seq = 0;
const rands = [0.25, 0.75]; // 第一次命中当前下标 1，第二次取到 3
check(
  "随机源命中当前下标时重抽",
  pickNativeNextIndex({ mode: "shuffle", index: 1, length: 4, autoContinue: true, rand: () => rands[seq++] ?? 0.75 }),
  3
);

console.log("单曲循环与边界");

check("单曲循环不预置（原生 REPEAT_MODE_ONE）", pickNativeNextIndex({ mode: "single", index: 0, length: 5, autoContinue: true }), null);
check("空队列不预置", pickNativeNextIndex({ mode: "order", index: 0, length: 0, autoContinue: true }), null);
check("当前曲目不在队列时取第一首", pickNativeNextIndex({ mode: "order", index: -1, length: 5, autoContinue: true }), 0);

console.log("按 key 定位曲目");

const list = [
  { platformId: "netease", id: "33911781", name: "A" },
  { platformId: "qq", id: "102065756", name: "B" },
];
check("命中 trackKey", findTrackByKey(list, "qq:102065756")?.name, "B");
check("未命中返回 null", findTrackByKey(list, "netease:999"), null);
check("空 key 返回 null", findTrackByKey(list, ""), null);

console.log("预置多首（原生队列缓冲）");

check(
  "订单模式连续预置 3 首",
  pickNativeNextIndices({ mode: "order", index: 0, length: 6, autoContinue: true }, 3),
  [1, 2, 3]
);
check(
  "订单模式临近末首时只预置剩余曲目",
  pickNativeNextIndices({ mode: "order", index: 4, length: 6, autoContinue: true }, 3),
  [5]
);
check(
  "订单末首开启续播时不预置",
  pickNativeNextIndices({ mode: "order", index: 5, length: 6, autoContinue: true }, 3),
  []
);
check(
  "订单末首关闭续播时循环到队首",
  pickNativeNextIndices({ mode: "order", index: 5, length: 6, autoContinue: false }, 3),
  [0, 1, 2]
);
check(
  "订单单曲队列不重复预置自身",
  pickNativeNextIndices({ mode: "order", index: 0, length: 1, autoContinue: false }, 3),
  []
);
check(
  "单曲循环不预置多首",
  pickNativeNextIndices({ mode: "single", index: 0, length: 6, autoContinue: true }, 3),
  []
);
const chain = pickNativeNextIndices(
  { mode: "shuffle", index: 2, length: 6, autoContinue: true, rand: () => 0.55 },
  3
);
check("随机预置数量正确", chain.length, 3);
check("随机预置不含当前曲目", chain.includes(2), false);
check("随机预置内部不重复", new Set(chain).size, chain.length);
check(
  "随机预置最多不超过队列长度",
  pickNativeNextIndices({ mode: "shuffle", index: 0, length: 2, autoContinue: true, rand: () => 0.9 }, 5).length,
  1
);

console.log("预置深度");

// 前台有网页实时补货，深预置只会白白多打解析请求；切后台后网页随时被冻结，
// 必须一次多交几首，否则原生播完缓冲就停（真机「挂后台只播 1~3 首」）。
check("前台预置 4 首", nativePrefetchDepth("visible"), 4);
check("后台加深到 10 首", nativePrefetchDepth("hidden"), 10);
check("状态未知按前台处理", nativePrefetchDepth(undefined), 4);

console.log("队尾补货");

// 订单模式停在末首：pickNativeNextIndices 返回空，正常续播靠 ended 回调，
// 网页冻结时没人执行 → 必须提前抓相似曲目补进原生队列。
check(
  "订单末首开启自动续播时需要补货",
  needsTailPrefetch({ mode: "order", index: 4, length: 5, autoContinue: true }),
  true
);
check(
  "订单末首关闭自动续播时循环回队首，无需补货",
  needsTailPrefetch({ mode: "order", index: 4, length: 5, autoContinue: false }),
  false
);
check(
  "订单中间曲目无需补货",
  needsTailPrefetch({ mode: "order", index: 2, length: 5, autoContinue: true }),
  false
);
check(
  "单曲循环无需补货",
  needsTailPrefetch({ mode: "single", index: 4, length: 5, autoContinue: true }),
  false
);
check(
  "随机模式无需补货",
  needsTailPrefetch({ mode: "shuffle", index: 4, length: 5, autoContinue: true }),
  false
);
check(
  "空队列无需补货",
  needsTailPrefetch({ mode: "order", index: 0, length: 0, autoContinue: true }),
  false
);

check("剩余 1 首低于前台深度时提前补货", needsTailPrefetch({ mode: "order", index: 3, length: 5, autoContinue: true }, 4), true);
check("剩余 3 首低于后台深度时提前补货", needsTailPrefetch({ mode: "order", index: 1, length: 5, autoContinue: true }, 10), true);
check("剩余曲目已覆盖目标深度时不补货", needsTailPrefetch({ mode: "order", index: 0, length: 5, autoContinue: true }, 4), false);
check("无效当前下标不请求推荐", needsTailPrefetch({ mode: "order", index: -1, length: 5, autoContinue: true }, 10), false);
check("目标深度为零不补货", needsTailPrefetch({ mode: "order", index: 4, length: 5, autoContinue: true }, 0), false);

finish();
