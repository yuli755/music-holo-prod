/**
 * 分片（chunk）加载失败自愈 —— 错误隔离第 3 层
 * ==================================================================
 * 触发场景（线上真实存在，非假想）：
 *   1. **部署换代**：用户手机里还开着旧 HTML，它引用的 `chunk-abc.js` 在新产物里已不存在
 *      → 视图切换时 chunk 404，页面卡在半屏；
 *   2. **弱网半途中断**：chunk 下载失败（本项目走 cpolar 隧道 + 手机蜂窝网，概率不低）。
 *
 * 自愈策略：
 *   - **chunk 失败 + 在线 → 整页重载一次**（唯一能拿到新 HTML/新 chunk 表的手段）；
 *   - **离线 → 不重载**（PWA 壳本来就能离线打开，重载只会白屏，且SW 走 network-first 会失败）；
 *   - **防重载死循环**：给同一个页面设一次性标记，重载后若再次 chunk 失败，
 *     不再重载，交回 UI 展示降级卡片（否则"chunk 永远 404"的极端情况下会无限刷新）。
 *
 * 纯逻辑 + 可注入时钟/存储 → node 可测。
 */
import { shouldReloadOnChunkFailure } from "./errorClassify.ts";

export type ChunkRecovery = "reload" | "degrade" | "ignore";

/** 可注入的最小存储面（浏览器传 sessionStorage，测试传 Map 包装） */
export interface KvStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 标记有效期：只拦"刚重载完立刻又炸"，超过这个窗口就该允许再试一次 */
export const RELOAD_MARK_TTL_MS = 60_000;

export const reloadMarkKey = (path: string): string => `music-holo-err-reload:${path || "/"}`;

/**
 * 决策：分片加载失败后该做什么。
 * @param input       被抛出的错误
 * @param ctx.isOffline   设备是否离线
 * @param ctx.path        当前页面路径（标记按页面隔离）
 * @param ctx.now         当前时间戳
 * @param ctx.store       一次性标记存储
 */
export function decideChunkRecovery(
  input: unknown,
  ctx: { isOffline: boolean; path: string; now: number; store: KvStore | null }
): ChunkRecovery {
  if (!shouldReloadOnChunkFailure(input, ctx.isOffline)) {
    // 非 chunk 类错误：交给上层（边界组件展示降级卡片），或本就是网络类，重载无用
    return "ignore";
  }
  const key = reloadMarkKey(ctx.path);
  let marked: number | null = null;
  try {
    const raw = ctx.store?.getItem(key);
    marked = raw ? Number(raw) : null;
  } catch {
    marked = null; // 隐私模式 / 存储不可用：保守当作没标记，允许这一轮重载
  }
  if (marked !== null && Number.isFinite(marked) && ctx.now - marked < RELOAD_MARK_TTL_MS) {
    return "degrade"; // 刚重载过还是失败 → 停止重载，降级展示
  }
  try {
    ctx.store?.setItem(key, String(ctx.now));
  } catch {
    /* 存不下就算了：最坏是多刷一次，不影响正确性 */
  }
  return "reload";
}

/** 重载成功后清标记：调用点在页面启动时执行一次，避免标记长期残留压制后续自愈 */
export function clearReloadMark(store: KvStore | null, path: string): void {
  try {
    store?.removeItem(reloadMarkKey(path));
  } catch {
    /* 忽略 */
  }
}
