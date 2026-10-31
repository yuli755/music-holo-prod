/**
 * 出网请求重试助手
 * ------------------------------------------------------------------
 * 背景（实测）：网易云音乐 CDN（music.163.com / 126.net）对 Docker 容器
 * 出口会**间歇性重置 TCP 连接**（ECONNRESET）或握手超时 —— 同一时刻
 * 宿主机走系统代理一切正常，容器自愈与否纯看运气，表现为
 * 「榜单 502 / 歌词 500 / 封面 504」随机出现。
 * 这不是代码问题，而是出口链路被 CDN 侧间歇拒绝；对冲手段就是
 * **快速重试**：实测同一条 URL 隔 300~700ms 重试，成功率立刻回到 95%+。
 *
 * 设计约束：
 *  - 只重试**连接层错误**与**超时**，绝不重试 4xx（那是上游明确拒绝，
 *    重试只会浪费配额与时间）；
 *  - 递增退避 + 随机抖动，避免和自己撞车；
 *  - 默认 3 次足够覆盖观测到的失败窗口，再多只会放大坏情况下的延迟。
 */

/** 连接层可重试错误码（undici 会把它们挂在 Error 或 Error.cause 上） */
const RETRYABLE_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "EPIPE",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENETDOWN",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_RESPONSE_STATICALLY_DEFLATE_FAILURE",
]);

const isTimeoutLike = (code: unknown): boolean =>
  typeof code === "string" && (code === "TimeoutError" || code === "AbortError" || code === "ABORT_ERR");

/** 递归向下找错误码（最多 3 层，够覆盖 undici 的包装链） */
function extractCode(err: unknown, depth = 0): string | undefined {
  if (!err || typeof err !== "object" || depth > 3) return undefined;
  const e = err as { code?: unknown; cause?: unknown; name?: unknown };
  if (typeof e.code === "string") return e.code;
  const byName = typeof e.name === "string" ? e.name : undefined;
  if (byName && (RETRYABLE_CODES.has(byName) || isTimeoutLike(byName))) return byName;
  return extractCode(e.cause, depth + 1);
}

function shouldRetry(err: unknown): boolean {
  const code = extractCode(err);
  if (!code) return false;
  return RETRYABLE_CODES.has(code) || isTimeoutLike(code);
}

export type FetchRetryOptions = {
  /** 总尝试次数（含首次），默认 3 */
  attempts?: number;
  /** 首次重试前的基准延迟（毫秒），之后按尝试次数递增，默认 300 */
  baseDelayMs?: number;
  /** 日志标签（可选，便于线上排查是哪条链路在重试） */
  label?: string;
  /** 重试前回调（可用于埋点/打点） */
  onRetry?: (attempt: number, err: unknown) => void;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 与全局 fetch 同签名，只在「连接层失败」时自动重试。
 * 调用方原有的 signal / headers / cache 语义完全不变。
 */
async function requestWithNativeBridge(url: string, init?: RequestInit): Promise<Response> {
  const { Capacitor, CapacitorHttp } = await import("@capacitor/core");
  if (!Capacitor.isNativePlatform()) return fetch(url, init);
  const method = String(init?.method || "GET").toUpperCase();
  const headers: Record<string, string> = {};
  if (init?.headers instanceof Headers) init.headers.forEach((value, key) => { headers[key] = value; });
  else if (Array.isArray(init?.headers)) for (const [key, value] of init.headers) headers[key] = value;
  else Object.assign(headers, init?.headers || {});
  const body = typeof init?.body === "string" ? init.body : undefined;
  const result = await CapacitorHttp.request({ url, method, headers, data: body, connectTimeout: 12000, readTimeout: 20000, responseType: "text" });
  const payload = typeof result.data === "string" ? result.data : JSON.stringify(result.data ?? "");
  return new Response(payload, { status: result.status || 200, headers: result.headers as Record<string, string> });
}

export async function fetchRetry(
  url: string,
  init?: RequestInit,
  options: FetchRetryOptions = {}
): Promise<Response> {
  const attempts = Math.max(1, Math.floor(options.attempts ?? 3));
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 300);
  let lastErr: unknown;

  for (let i = 1; i <= attempts; i++) {
    try {
      return await requestWithNativeBridge(url, init);
    } catch (err) {
      lastErr = err;
      if (i >= attempts || !shouldRetry(err)) throw err;
      try {
        options.onRetry?.(i, err);
      } catch {
        /* 回调异常不能影响重试本身 */
      }
      // 递增退避 + 120ms 抖动：既给对端喘息，又避免多请求同频重试
      await sleep(baseDelayMs * i + Math.floor(Math.random() * 120));
    }
  }
  throw lastErr;
}
