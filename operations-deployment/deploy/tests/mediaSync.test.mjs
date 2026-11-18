/**
 * decideMediaSync / buildMediaPayload 单元测试（零依赖，node --experimental-strip-types 直跑）
 *
 * 钉住两条用真机事故换来的语义（docs 11.x / useNativeBackground 复盘注释）：
 *  A. 状态机迁移（播放↔暂停、点赞↔取消）必须绕开 1.2s 节流；
 *  B. 载荷是索引敏感的 "|" 分隔格式，liked 只能追加在末位、
 *     旧 5 段载荷不得错位读出 liked。
 */
import {
  NATIVE_SYNC_THROTTLE_MS,
  POSITION_SYNC_MAX_AGE_MS,
  buildMediaPayload,
  decideMediaSync,
  shouldSkipPositionSync,
} from "../../../src/lib/mediaSync.ts";
import { check, finish } from "./harness.mjs";

const S = (o = {}) => ({ title: "A", subtitle: "B", artwork: "", playing: true, duration: 200, liked: false, ...o });

console.log("decideMediaSync —— 原生通知同步决策\n");

/* ---- 载荷格式（索引约定） ---- */
check(
  "payload 索引：3=playing，5=liked，末位=position",
  buildMediaPayload(S({ playing: false, liked: true })),
  "A|B||false|200|true|0"
);
check(
  "duration/liked 缺省 → 0|false|0",
  buildMediaPayload({ title: "x", subtitle: "", artwork: "", playing: true }),
  "x|||true|0|false|0"
);

/* ---- 基础分支 ---- */
const p0 = buildMediaPayload(S());
check("内容未变 → 不发", decideMediaSync(S(), p0, 5000, 4000), { send: false, reason: "unchanged" });
check("首次同步（无历史）→ first", decideMediaSync(S(), "", 5000, 0), { send: true, reason: "first" });

/* ---- C. 播放位置必须进载荷（真机后台进度冻结的网页侧根因） ----
 * 真机事故（2026-11-04）：原生 MediaSession 的 position 永远是 0，
 * 通知栏进度条不动 —— 因为载荷里压根没有 position 字段，
 * 网页位置变了但 payload 不变 → 被判为 unchanged → 永不下发。
 * 位置追加在**末尾**（liked 之后），保持既有索引约定不变。 */
check("position 进载荷末位", buildMediaPayload(S({ position: 42 })), "A|B||true|200|false|42");
check(
  "位置变化 → 节流窗到期后发送（让原生拿到新位置）",
  decideMediaSync(S({ position: 41 }), p0, 4000 + NATIVE_SYNC_THROTTLE_MS, 4000),
  { send: true, reason: "interval" }
);

/* ---- 节流与到期 ---- */
check(
  "歌词跳行（artwork 变）落在节流窗内 → 不发",
  decideMediaSync(S({ artwork: "u2" }), p0, 4500, 4000),
  { send: false, reason: "throttled" }
);
check(
  "节流窗到期 → interval 发送",
  decideMediaSync(S({ artwork: "u2" }), p0, 4000 + NATIVE_SYNC_THROTTLE_MS, 4000),
  { send: true, reason: "interval" }
);

/* ---- A. 状态迁移绕开节流（真机事故回归护栏） ---- */
check(
  "暂停 = 状态迁移 → 无视节流立刻发",
  decideMediaSync(S({ playing: false }), p0, 4100, 4000),
  { send: true, reason: "state-change" }
);
check(
  "点赞 = 状态迁移 → 暂停态下也立刻发（2026-10-23 修复的 bug）",
  decideMediaSync(S({ playing: false, liked: true }), buildMediaPayload(S({ playing: false })), 4100, 4000),
  { send: true, reason: "state-change" }
);
check(
  "换歌 → new-track 优先于节流",
  decideMediaSync(S({ title: "C" }), p0, 4100, 4000),
  { send: true, reason: "new-track" }
);

/* ---- D. 纯位置推进可以跳过（后台高频 IPC 的省电护栏） ----
 * 原生每秒自走时钟刷新 MediaSession，网页逐秒再推位置是重复工作。
 * 但暂停/换歌/大幅 seek 必须照常发；同时用 10 秒上限兜住外推误差。 */
const p40 = buildMediaPayload(S({ position: 40 }));
check(
  "只有位置自然推进（+1s，且距上次同步不久）→ 跳过",
  shouldSkipPositionSync(p40, S({ position: 41 }), 5000, 4000),
  true
);
check(
  "距上次同步达到上限 → 不再跳过，强制校准",
  shouldSkipPositionSync(p40, S({ position: 41 }), 4000 + POSITION_SYNC_MAX_AGE_MS, 4000),
  false
);
check(
  "暂停态的位置变化（多为 seek）→ 不跳过",
  shouldSkipPositionSync(buildMediaPayload(S({ position: 40, playing: false })), S({ position: 41, playing: false }), 5000, 4000),
  false
);
check(
  "标题变化 → 不跳过",
  shouldSkipPositionSync(p40, S({ position: 41, title: "C" }), 5000, 4000),
  false
);
check(
  "大幅跳变（seek 30s 以上）→ 不跳过",
  shouldSkipPositionSync(p40, S({ position: 70 }), 5000, 4000),
  false
);
check(
  "首次同步（无历史载荷）→ 不跳过",
  shouldSkipPositionSync("", S({ position: 41 }), 5000, 0),
  false
);
check(
  "旧 5 段载荷没有 position → 不跳过",
  shouldSkipPositionSync("A|B||true|200", S({ position: 41 }), 5000, 4000),
  false
);

/* ---- B. 旧 5 段载荷兼容（升级瞬间不错位误发） ---- */
const legacy5 = "A|B||true|200";
check(
  "旧 5 段载荷不得把 duration 误读成 liked → 无伪迁移，节流正常生效",
  decideMediaSync(S({ liked: true }), legacy5, 4100, 4000),
  { send: false, reason: "throttled" } // 若无 length 护栏：undefined!=="true" 会被当成 liked 迁移 → 节流失效
);
check(
  "旧 5 段载荷 + 换歌仍正常识别",
  decideMediaSync(S({ title: "C", liked: true }), legacy5, 4100, 4000),
  { send: true, reason: "new-track" }
);

console.log("");
finish();
