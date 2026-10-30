/**
 * decideMediaSync / buildMediaPayload 单元测试（零依赖，node --experimental-strip-types 直跑）
 *
 * 钉住两条用真机事故换来的语义（docs 11.x / useNativeBackground 复盘注释）：
 *  A. 状态机迁移（播放↔暂停、点赞↔取消）必须绕开 1.2s 节流；
 *  B. 载荷是索引敏感的 "|" 分隔格式，liked 只能追加在末位、
 *     旧 5 段载荷不得错位读出 liked。
 */
import { NATIVE_SYNC_THROTTLE_MS, buildMediaPayload, decideMediaSync } from "../../../shared-web-app/src/lib/mediaSync.ts";
import { check, finish } from "./harness.mjs";

const S = (o = {}) => ({ title: "A", subtitle: "B", artwork: "", playing: true, duration: 200, liked: false, ...o });

console.log("decideMediaSync —— 原生通知同步决策\n");

/* ---- 载荷格式（索引约定） ---- */
check(
  "payload 索引：3=playing，末位=liked",
  buildMediaPayload(S({ playing: false, liked: true })),
  "A|B||false|200|true"
);
check("duration/liked 缺省 → 0|false", buildMediaPayload({ title: "x", subtitle: "", artwork: "", playing: true }), "x|||true|0|false");

/* ---- 基础分支 ---- */
const p0 = buildMediaPayload(S());
check("内容未变 → 不发", decideMediaSync(S(), p0, 5000, 4000), { send: false, reason: "unchanged" });
check("首次同步（无历史）→ first", decideMediaSync(S(), "", 5000, 0), { send: true, reason: "first" });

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
