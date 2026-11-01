/**
 * Music Holo · 端侧 LX 运行时宿主（主线程侧）
 * ------------------------------------------------------------------
 * 负责三件事：
 *   1. 启动并持有 Worker（脚本真正执行的地方），按脚本内容缓存实例
 *   2. 代理 Worker 发来的网络请求 —— 必须回主线程走 CapacitorHttp，
 *      原生侧发包才能绕过 CORS / 防盗链 / Referer 校验
 *   3. 超时熔断：脚本卡死就 terminate Worker，绝不让 UI 线程等它
 *
 * 为什么不直接在主线程 new Function：见 clientLx.worker.ts 顶部说明。
 */

import { parseScriptMeta, type LxScriptMeta } from "./scriptMeta";
import { fetchRetry } from "./httpRetry";
import { md5Hex } from "./clientCrypto";
import { getPlatform, toLxMusicInfo, QUALITY_PRIORITY, type QualityKey } from "./platforms";
import { extractClientUrl } from "./lxUrlExtract";
import { CLIENT_LX_WORKER_SOURCE } from "./clientLxWorkerSource";
import type { MusicInfo, ResolvedAudioResult } from "@/types/music";

export { extractClientUrl };

export interface ClientLxSourceDef {
  key: string;
  name: string;
  type: string;
  actions: string[];
  qualitys: string[];
}

export interface ClientLxSession {
  /** 脚本内容哈希，作缓存键 */
  hash: string;
  meta: LxScriptMeta;
  sources: Record<string, ClientLxSourceDef>;
  invoke: (source: string, action: string, info: Record<string, unknown>) => Promise<unknown>;
  dispose: () => void;
}

/** 脚本初始化（等 inited 握手）的超时 */
const LOAD_TIMEOUT_MS = 10_000;
/** 单次 invoke 的超时：超过就判定脚本或上游没救了 */
const INVOKE_TIMEOUT_MS = 12_000;
/** 单条 lx.request 的上限，脚本自己传的 timeout 也不得超过这个值 */
const HTTP_TIMEOUT_CAP_MS = 20_000;

/* ============================== 网络代理 ============================== */

/**
 * 执行 Worker 委托的一条请求。
 * 走 fetchRetry → 原生端自动切 CapacitorHttp，Web 端走 fetch。
 */
async function performProxiedRequest(
  url: string,
  options: Record<string, any>
): Promise<{ resp: unknown; body: unknown }> {
  const method = String(options.method || "GET").toUpperCase();
  const headers: Record<string, string> = {};
  const rawHeaders = options.headers && typeof options.headers === "object" ? options.headers : {};
  for (const k of Object.keys(rawHeaders)) headers[k] = String(rawHeaders[k]);

  let body: string | undefined;
  if (options.form && typeof options.form === "object") {
    body = new URLSearchParams(options.form as Record<string, string>).toString();
    if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    }
  } else if (options.body !== undefined && method !== "GET" && method !== "HEAD") {
    if (typeof options.body === "string") {
      body = options.body;
    } else {
      body = JSON.stringify(options.body);
      if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
        headers["Content-Type"] = "application/json";
      }
    }
  }

  const timeoutMs = Math.min(Number(options.timeout) || 15_000, HTTP_TIMEOUT_CAP_MS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchRetry(
      url,
      { method, headers, body, signal: controller.signal },
      { attempts: 2, baseDelayMs: 200, label: "client-lx" }
    );
    const text = await res.text();
    const resHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      resHeaders[k] = v;
    });

    // LX 脚本普遍直接拿 body 当对象用，content-type 不可靠时按内容猜
    let parsed: unknown = text;
    const ct = resHeaders["content-type"] || "";
    if (/json/i.test(ct) || /^\s*[[{]/.test(text)) {
      try {
        parsed = JSON.parse(text);
      } catch {
        /* 保持原文本 */
      }
    }

    return {
      resp: {
        statusCode: res.status,
        statusMessage: res.statusText,
        headers: resHeaders,
        body: parsed,
        bytes: text.length,
      },
      body: parsed,
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ============================== Worker 会话 ============================== */

type PendingInvoke = {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

function createSession(code: string, hash: string): Promise<ClientLxSession> {
  const meta = parseScriptMeta(code);

  return new Promise<ClientLxSession>((resolve, reject) => {
    /**
     * 用 Blob URL 起 Worker，而不是 `new Worker(new URL("./x.worker.ts", ...))`。
     * 后者在 Turbopack 下不会被转译（产物仍是带类型语法的 .ts），
     * 浏览器加载即 SyntaxError，端侧音源在真机上必然启动失败。
     */
    let worker: Worker;
    let blobUrl = "";
    try {
      blobUrl = URL.createObjectURL(
        new Blob([CLIENT_LX_WORKER_SOURCE], { type: "text/javascript" })
      );
      worker = new Worker(blobUrl);
    } catch (err: any) {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      reject(new Error(`无法启动音源执行环境：${err?.message || String(err)}`));
      return;
    }

    let settled = false;
    let invokeSeq = 0;
    const pending = new Map<number, PendingInvoke>();

    const dispose = () => {
      for (const [, p] of pending) {
        clearTimeout(p.timer);
        p.reject(new Error("音源执行环境已关闭"));
      }
      pending.clear();
      worker.terminate();
      // Blob URL 不回收会一直占着内存，Worker 已终止后它也没用了
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
        blobUrl = "";
      }
    };

    const loadTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      dispose();
      reject(new Error(`音源「${meta.name}」初始化超时（${LOAD_TIMEOUT_MS / 1000}s 内未发出 inited）`));
    }, LOAD_TIMEOUT_MS);

    const session: ClientLxSession = {
      hash,
      meta,
      sources: {},
      invoke: (source, action, info) =>
        new Promise((res, rej) => {
          const id = ++invokeSeq;
          const timer = setTimeout(() => {
            pending.delete(id);
            // 脚本卡住了，整个 Worker 不可信，直接废弃并从缓存摘掉
            sessionCache.delete(hash);
            dispose();
            rej(new Error(`音源执行 ${action} 超时（${INVOKE_TIMEOUT_MS / 1000}s）`));
          }, INVOKE_TIMEOUT_MS);
          pending.set(id, { resolve: res, reject: rej, timer });
          worker.postMessage({ type: "invoke", id, source, action, info });
        }),
      dispose: () => {
        sessionCache.delete(hash);
        dispose();
      },
    };

    worker.onerror = (event) => {
      const message = event.message || "音源执行环境异常";
      if (!settled) {
        settled = true;
        clearTimeout(loadTimer);
        dispose();
        reject(new Error(message));
        return;
      }
      for (const [, p] of pending) {
        clearTimeout(p.timer);
        p.reject(new Error(message));
      }
      pending.clear();
    };

    worker.onmessage = async (event: MessageEvent<any>) => {
      const msg = event.data || {};

      if (msg.type === "loaded") {
        if (settled) return;
        settled = true;
        clearTimeout(loadTimer);
        session.sources = msg.sources || {};
        if (!Object.keys(session.sources).length) {
          dispose();
          reject(new Error(`音源「${meta.name}」未声明任何可用平台（sources 为空或 key 不合法）`));
          return;
        }
        resolve(session);
        return;
      }

      if (msg.type === "loadError") {
        if (settled) return;
        settled = true;
        clearTimeout(loadTimer);
        dispose();
        reject(new Error(msg.message || "音源脚本加载失败"));
        return;
      }

      if (msg.type === "httpRequest") {
        // Worker 不能用 CapacitorHttp，网络一律由主线程代发
        try {
          const { resp, body } = await performProxiedRequest(msg.url, msg.options || {});
          worker.postMessage({ type: "httpResult", id: msg.id, resp, body });
        } catch (err: any) {
          worker.postMessage({
            type: "httpError",
            id: msg.id,
            message: err?.name === "AbortError" ? "请求超时" : err?.message || String(err),
          });
        }
        return;
      }

      if (msg.type === "invokeResult") {
        const p = pending.get(msg.id);
        if (p) {
          pending.delete(msg.id);
          clearTimeout(p.timer);
          p.resolve(msg.value);
        }
        return;
      }

      if (msg.type === "invokeError") {
        const p = pending.get(msg.id);
        if (p) {
          pending.delete(msg.id);
          clearTimeout(p.timer);
          p.reject(new Error(msg.message || "音源执行失败"));
        }
        return;
      }
    };

    worker.postMessage({
      type: "load",
      code,
      scriptInfo: {
        name: meta.name,
        description: meta.description,
        version: meta.version,
        author: meta.author,
        homepage: meta.homepage,
      },
    });
  });
}

/** 已加载的脚本会话（按脚本内容哈希缓存，避免每首歌重新初始化） */
const sessionCache = new Map<string, Promise<ClientLxSession>>();

/** 加载端侧 LX 脚本（带缓存；失败自动摘除缓存以便重试） */
export function loadClientLxScript(code: string): Promise<ClientLxSession> {
  const hash = md5Hex(code);
  const hit = sessionCache.get(hash);
  if (hit) return hit;
  const pending = createSession(code, hash).catch((err) => {
    sessionCache.delete(hash);
    throw err;
  });
  sessionCache.set(hash, pending);
  return pending;
}

/** 清空全部会话（音源列表变更时调用，确保下次用新代码） */
export function disposeAllClientLxScripts(): void {
  for (const [, promise] of sessionCache) {
    void promise.then((s) => s.dispose()).catch(() => {});
  }
  sessionCache.clear();
}

/* ============================== 解析入口 ============================== */

/** 按用户请求音质从高到低排出候选，只取脚本真正声明支持的 */
function qualityCandidates(declared: string[], preferred: string): string[] {
  if (!declared.length) return [preferred];
  const idx = QUALITY_PRIORITY.indexOf(preferred as QualityKey);
  const order = idx >= 0 ? QUALITY_PRIORITY.slice(idx) : QUALITY_PRIORITY;
  const supported = order.filter((q) => declared.includes(q));
  if (supported.length) return supported.slice(0, 2);
  // 脚本只声明了标准集合外的标签（hq / standard 之类），试它的第一个
  return [declared[0]];
}

export interface ClientLxAttempt {
  quality: string;
  error?: string;
  ms: number;
}

/**
 * 用端侧 LX 脚本解析直链。
 * 按音质降级最多尝试两档；全失败时抛出带每档原因的错误，调用方据此决定是否走公开通道兜底。
 */
export async function resolveWithClientLx(
  code: string,
  musicInfo: MusicInfo,
  preferredQuality: QualityKey
): Promise<{ result: ResolvedAudioResult; attempts: ClientLxAttempt[] }> {
  const platform = getPlatform(musicInfo.platform);
  const lxKey = platform?.lxKey;
  if (!lxKey) {
    throw new Error(`${platform?.name ?? musicInfo.platform} 不在 LX 音源协议范围内（wy/tx/kg/kw/mg/qs）`);
  }

  const session = await loadClientLxScript(code);
  const sourceDef = session.sources[lxKey];
  if (!sourceDef) {
    throw new Error(`音源「${session.meta.name}」未提供 ${platform?.name ?? lxKey} 源`);
  }
  if (!sourceDef.actions.includes("musicUrl")) {
    throw new Error(`音源「${sourceDef.name}」不支持 musicUrl`);
  }

  const lxMusicInfo = toLxMusicInfo(musicInfo, sourceDef.qualitys);
  const attempts: ClientLxAttempt[] = [];

  for (const quality of qualityCandidates(sourceDef.qualitys, preferredQuality)) {
    const startedAt = Date.now();
    try {
      const raw = await session.invoke(lxKey, "musicUrl", { type: quality, musicInfo: lxMusicInfo });
      const url = extractClientUrl(raw);
      attempts.push({ quality, ms: Date.now() - startedAt });
      return {
        result: {
          url,
          quality,
          requestedQuality: preferredQuality,
          sourceName: session.meta.name,
          engine: "lx",
          format: /\.flac(\?|$)/i.test(url) ? "flac" : "mp3",
        },
        attempts,
      };
    } catch (err: any) {
      const message = err?.message || String(err);
      attempts.push({ quality, error: message, ms: Date.now() - startedAt });
      // 上游明确拒绝或不可达时，换音质通常也是同样结果，不再浪费时间
      if (/40[0-4]|50[0-3]|超时|不可达|封禁|无权限/i.test(message)) break;
    }
  }

  const detail = attempts.map((a) => `${a.quality}: ${a.error || "未知错误"}`).join("；");
  throw new Error(`音源「${session.meta.name}」解析失败（${detail}）`);
}
