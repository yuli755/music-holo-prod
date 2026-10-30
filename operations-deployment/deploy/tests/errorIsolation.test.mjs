/**
 * 前端四层错误隔离 · 纯逻辑单测
 * 运行：node --experimental-strip-types --no-warnings deploy/tests/errorIsolation.test.mjs
 * 钉住的语义：
 *  A. errorClassify：timeout/network/auth/chunk/render 归类与优先级、提示字典完整性
 *  B. errorTracker：同源去重计数、有界缓冲丢最旧+索引回收、reporter 异常隔离、snapshot 增量
 *  C. chunkLoad：在线 chunk 失败→reload；离线→ignore；60s 内二次失败→degrade（防死循环）；
 *     标记按路径隔离；重载标记过期后允许再次自愈
 */
import { check, finish } from "./harness.mjs";
import { classifyTransportError, ERROR_CLASS_HINT, shouldReloadOnChunkFailure } from "../../../shared-web-app/src/lib/errorClassify.ts";
import { createTracker, MAX_ENTRIES } from "../../../shared-web-app/src/lib/errorTracker.ts";
import { decideChunkRecovery, clearReloadMark, reloadMarkKey, RELOAD_MARK_TTL_MS } from "../../../shared-web-app/src/lib/chunkLoad.ts";

/* ==================== A. 归类 ==================== */
check("归类-timeout", classifyTransportError(new Error("请求超时（15s）")), "timeout");
check("归类-timeout-abort", classifyTransportError(Object.assign(new Error("signal aborted"), { name: "AbortError" })), "timeout");
check("归类-network", classifyTransportError(new TypeError("Failed to fetch")), "network");
check("归类-network-cn", classifyTransportError("网络连接中断"), "network");
check("归类-auth-后端码", classifyTransportError({ error: "需要登录后使用", code: "AUTH_REQUIRED" }), "auth");
check("归类-auth-字符串", classifyTransportError("HTTP 401 Unauthorized"), "auth");
check("归类-chunk-webpack", classifyTransportError(new Error("Loading chunk 42 failed. (error: http://x/chunk-42.js)")), "chunk");
check("归类-chunk-next", classifyTransportError("Failed to fetch dynamically imported module: http://x/app/layout.js"), "chunk");
check("归类-render", classifyTransportError(new Error("Cannot read properties of undefined (reading 'id')")), "render");
check("归类-other", classifyTransportError(new Error("袜子掉进了洗衣机")), "other");
check("归类-优先级chunk压过fetch文案", classifyTransportError("Failed to fetch dynamically imported module"), "chunk");
check("提示字典六类齐全", ["timeout", "network", "auth", "chunk", "render", "other"].every((k) => typeof ERROR_CLASS_HINT[k] === "string" && ERROR_CLASS_HINT[k].length > 0), true);
check("离线时 chunk 也不重载", shouldReloadOnChunkFailure(new Error("Loading chunk 7 failed."), true), false);
check("在线时 chunk 失败该重载", shouldReloadOnChunkFailure(new Error("Loading chunk 7 failed."), false), true);
check("在线时 网络错误不重载", shouldReloadOnChunkFailure(new TypeError("Failed to fetch"), false), false);

/* ==================== B. 账本 ==================== */
const t = createTracker();
check("push 分配递增 seq", t.push({ message: "第一个错", source: "window" }).seq, 1);
check("同源去重累加 count", [t.push({ message: "重复错" }).count, t.push({ message: "重复错" }).count], [1, 2]);
check("去重不产生第二条目", t.size(), 2);
check("不同 source 分开记账", t.push({ message: "重复错", source: "boundary" }).seq, 3);
check("snapshot 升序且带副本", t.snapshot(0).length === 3 && t.snapshot(0)[0].message === "第一个错", true);
check("snapshot(after) 增量", t.snapshot(2).map((e) => e.seq), [3]);
check("归类入账 kind", t.push({ message: "需要登录后使用", source: "boundary" }).kind, "auth");

/* 有界缓冲：灌 MAX+5 条， oldest 被丢且其去重索引被回收 */
const t2 = createTracker();
for (let i = 0; i < MAX_ENTRIES + 5; i++) t2.push({ message: `错误-${i}` });
const snap = t2.snapshot();
check("缓冲有界", snap.length, MAX_ENTRIES);
check("丢的是最旧的", snap[0].message, "错误-5");
check("最旧条目可重新入账（索引已回收）", [t2.push({ message: "错误-0" }).count, t2.push({ message: "错误-0" }).count], [1, 2]);

/* reporter：收到新条目 + reporter 自身异常不冒泡 */
const t3 = createTracker();
const seen = [];
const off = t3.registerReporter((e) => seen.push(e.message));
t3.registerReporter(() => {
  throw new Error("上报通道炸了");
});
let bubble = null;
try {
  t3.push({ message: "触发上报" });
} catch (e) {
  bubble = String(e);
}
check("reporter 收到新条目", seen, ["触发上报"]);
check("reporter 异常不冒泡", bubble, null);
off();
t3.push({ message: "取消注册后" });
check("取消注册后不再推送", seen.length, 1);
check("账本内 report 前重复 push 不重复推送", seen.length, 1);

/* ==================== C. chunk 自愈 ==================== */
const memStore = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
};
const mkErr = (msg) => new Error(msg);
const T0 = 1_780_000_000_000;

const s1 = memStore();
check("在线+chunk 失败 → reload", decideChunkRecovery(mkErr("Loading chunk 3 failed."), { isOffline: false, path: "/", now: T0, store: s1 }), "reload");
check("reload 决策留下了标记", s1.getItem(reloadMarkKey("/")) !== null, true);
check("60s 内二次 chunk 失败 → degrade（防死循环）", decideChunkRecovery(mkErr("Loading chunk 3 failed."), { isOffline: false, path: "/", now: T0 + 5000, store: s1 }), "degrade");
check("标记过期后允许再次自愈", decideChunkRecovery(mkErr("Loading chunk 9 failed."), { isOffline: false, path: "/", now: T0 + RELOAD_MARK_TTL_MS + 1, store: s1 }), "reload");
check("离线 chunk 失败 → ignore", decideChunkRecovery(mkErr("Loading chunk 4 failed."), { isOffline: true, path: "/", now: T0, store: memStore() }), "ignore");
check("非 chunk 错误 → ignore（交边界降级）", decideChunkRecovery(new TypeError("Failed to fetch"), { isOffline: false, path: "/", now: T0, store: memStore() }), "ignore");
const s2 = memStore();
check("标记按路径隔离", decideChunkRecovery(mkErr("Loading chunk 1 failed."), { isOffline: false, path: "/stage", now: T0 + 1000, store: s2 }), "reload");
s2.setItem(reloadMarkKey("/"), String(T0));
check("其它页面的标记不干扰", decideChunkRecovery(mkErr("Loading chunk 1 failed."), { isOffline: false, path: "/other", now: T0 + 1000, store: s2 }), "reload");
clearReloadMark(s2, "/");
check("clearReloadMark 清除标记", s2.getItem(reloadMarkKey("/")), null);
check("store=null 时决策仍工作（记不上标记但允许 reload）", decideChunkRecovery(mkErr("Loading chunk 5 failed."), { isOffline: false, path: "/", now: T0, store: null }), "reload");

finish("errorIsolation");
