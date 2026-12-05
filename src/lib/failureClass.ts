/**
 * 播放失败分级
 * ------------------------------------------------------------------
 * 事故背景：弱网或通道整体故障时，每一首都会解析失败，而自动跳过
 * 逻辑把「通道挂了」当成「这首歌不可用」，于是整队列在用户看不见的
 * 时间里飞快空转 —— 用户体感是产品瘫痪，实际上一首歌都没坏。
 *
 * 分级规则：
 *   - global：网络断开、上游整体不可达、目录/通道整体故障 →
 *     **不自动跳过**，停在当前曲目并提示重试；
 *   - track：单曲确实不可播（无版权、身份不符、音源未返回地址）→
 *     保持原有自动跳过。
 *
 * 纯函数，便于 Node 直跑测试。
 */

// 只做类型引用：纯函数模块保持零运行时依赖，便于 Node 直跑测试
import type { AppError, ErrorCode } from "@/lib/errors";

export type FailureKind = "global" | "track";

/** 这些错误码代表「环境/通道整体不可用」，不是单曲问题 */
const GLOBAL_CODES: ReadonlySet<string> = new Set<ErrorCode>([
  "UPSTREAM_UNAVAILABLE",
  "NETWORK_ERROR",
  "CATALOG_UNAVAILABLE",
]);

export interface FailureContext {
  /** navigator.onLine === false */
  offline?: boolean;
}

export function classifyFailure(
  error: AppError | null | undefined,
  context: FailureContext = {}
): FailureKind {
  if (context.offline) return "global";
  if (!error) return "track";
  return GLOBAL_CODES.has(error.code) ? "global" : "track";
}

/** 只有单曲级失败才允许自动连跳 */
export function shouldAutoSkip(kind: FailureKind): boolean {
  return kind === "track";
}

/** 给用户看的全局故障提示（与错误字典语气一致，直接可展示） */
export function globalFailureMessage(kind: FailureKind): string {
  return kind === "global"
    ? "网络或解析通道暂时不可用，已暂停自动切换，请检查网络后点播放重试"
    : "";
}
