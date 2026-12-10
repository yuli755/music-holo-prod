import * as vm from "node:vm";
import * as nodeCrypto from "node:crypto";
import * as zlib from "node:zlib";
import { types as utilTypes } from "node:util";
import { parseScriptMeta, type LxScriptMeta } from "./scriptMeta";

/**
 * LX Music 自定义源运行时（服务端）
 * - 在 Node vm 沙箱中执行脚本，并注入 globalThis.lx（EVENT_NAMES / on / send / request / utils / env / version / currentScriptInfo）
 * - 等待脚本发送 inited 事件后，才视为初始化成功
 * - 通过 request 事件调用 musicUrl / lyric / pic
 * 注意：vm 不是安全边界，仅适用于受信任的本地工具场景。
 */

export type LxAction = "musicUrl" | "lyric" | "pic";

export interface LxSourceDef {
  key: string;
  name: string;
  type: string;
  actions: LxAction[];
  /** 脚本原始声明的音质标签，可能包含社区扩展值（hires / master / atmos 等） */
  qualitys: string[];
}

export interface LxUpdateAlert {
  log: string;
  updateUrl?: string;
}

export interface LxLoadedScript {
  hash: string;
  meta: LxScriptMeta;
  sources: Record<string, LxSourceDef>;
  updateAlert?: LxUpdateAlert;
  invoke: (source: string, action: LxAction, info: Record<string, unknown>) => Promise<unknown>;
}

export interface LxLyricResult {
  lyric: string;
  tlyric: string;
  rlyric: string;
  lxlyric: string;
}

const SOURCE_KEYS = ["kw", "kg", "tx", "wy", "mg", "local", "qs"];
const ACTIONS: LxAction[] = ["musicUrl", "lyric", "pic"];
const QUALITYS = [
  "128k",
  "192k",
  "320k",
  "flac",
  "hires",
  "flac24bit",
  "spatial",
  "atmos",
  "atmos_plus",
  "master",
] as const;
export type LxQuality = (typeof QUALITYS)[number];
const QUALITY_PRIORITY: LxQuality[] = [
  "master",
  "atmos_plus",
  "atmos",
  "flac24bit",
  "hires",
  "spatial",
  "flac",
  "320k",
  "192k",
  "128k",
];
const LOAD_TIMEOUT_MS = 15000;
const INVOKE_TIMEOUT_MS = 20000;
const SYNC_TIMEOUT_MS = 5000;
// 单次音质尝试限时：音源上游缓慢时快速失败并降级，避免整体请求被网关超时切断
const ATTEMPT_TIMEOUT_MS = 3500;
// 自动降级的最大次数，超过后停止尝试并汇总错误
const MAX_ATTEMPTS = 2;

const g = globalThis as unknown as {
  __holoLxCache?: Map<string, Promise<LxLoadedScript>>;
  __holoLxGuard?: boolean;
};
const cache: Map<string, Promise<LxLoadedScript>> = g.__holoLxCache ?? (g.__holoLxCache = new Map());
if (!g.__holoLxGuard) {
  g.__holoLxGuard = true;
  // 音源脚本内部未捕获的 Promise 错误不应导致服务进程崩溃
  process.on("unhandledRejection", (reason) => {
    console.warn("[lx] unhandled rejection:", reason);
  });
}

/** 判断是否为 LX 兼容脚本（否则走旧版 resolveMusic 兼容路径） */
export function isLxScript(code: string): boolean {
  return /EVENT_NAMES|globalThis|window\.lx|\blx\.(on|send|request)\b/.test(code);
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function normalizeSources(raw: unknown): Record<string, LxSourceDef> {
  const out: Record<string, LxSourceDef> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, any>)) {
    if (!SOURCE_KEYS.includes(key) || !value || typeof value !== "object") continue;
    const actions = (Array.isArray(value.actions) ? value.actions : ["musicUrl"]).filter((a: string) =>
      ACTIONS.includes(a as LxAction)
    ) as LxAction[];
    // 脚本声明的音质直接保留原始标签；降级时用 normalizeQualityLabel 统一映射
    const qualitys = Array.isArray(value.qualitys)
      ? value.qualitys.map((q: unknown) => String(q)).filter(Boolean)
      : [];
    out[key] = {
      key,
      name: String(value.name ?? key),
      type: String(value.type ?? "music"),
      actions: actions.length ? actions : ["musicUrl"],
      qualitys,
    };
  }
  return out;
}

function makeLxConsole(name: string) {
  const prefix = `[lx:${name}]`;
  return {
    log: (...args: unknown[]) => console.log(prefix, ...args),
    info: (...args: unknown[]) => console.info(prefix, ...args),
    warn: (...args: unknown[]) => console.warn(prefix, ...args),
    error: (...args: unknown[]) => console.error(prefix, ...args),
    debug: (...args: unknown[]) => console.debug(prefix, ...args),
  };
}

const toBuffer = (v: unknown): Buffer => {
  if (Buffer.isBuffer(v)) return v;
  if (v instanceof Uint8Array) return Buffer.from(v);
  return Buffer.from(String(v));
};

/** lx.request：不受浏览器跨域限制，返回取消函数 */
function createLxRequest(onResponse?: (url: string, status: number) => void) {
  return function lxRequest(
    url: string,
    options: any,
    callback: (err: unknown, resp?: unknown, body?: unknown) => void
  ): () => void {
    const opts = options && typeof options === "object" ? options : {};
    const controller = new AbortController();
    const timeoutMs = Math.min(Number(opts.timeout) || 20000, 60000);
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const method = String(opts.method || "GET").toUpperCase();

    const headers: Record<string, string> = {};
    const rawHeaders = opts.headers && typeof opts.headers === "object" ? opts.headers : {};
    for (const k of Object.keys(rawHeaders)) headers[k] = String(rawHeaders[k]);
    const hasHeader = (name: string) => Object.keys(headers).some((k) => k.toLowerCase() === name);

    let body: any;
    try {
      if (opts.form && typeof opts.form === "object") {
        body = new URLSearchParams(opts.form as Record<string, string>).toString();
        if (!hasHeader("content-type")) headers["Content-Type"] = "application/x-www-form-urlencoded";
      } else if (opts.formData && typeof opts.formData === "object") {
        const fd = new FormData();
        for (const k of Object.keys(opts.formData)) fd.append(k, String(opts.formData[k]));
        body = fd;
      } else if (opts.body !== undefined && method !== "GET" && method !== "HEAD") {
        if (typeof opts.body === "string" || Buffer.isBuffer(opts.body)) {
          body = opts.body;
        } else {
          body = JSON.stringify(opts.body);
          if (!hasHeader("content-type")) headers["Content-Type"] = "application/json";
        }
      }
    } catch (e) {
      clearTimeout(timer);
      setImmediate(() => callback(e));
      return () => {};
    }

    fetch(url, {
      method,
      headers,
      body,
      signal: controller.signal,
      redirect: "follow",
    } as any)
      .then(async (res) => {
        onResponse?.(url, res.status);
        const buf = Buffer.from(await res.arrayBuffer());
        const text = buf.toString("utf8");
        const resHeaders: Record<string, string> = {};
        res.headers.forEach((v, k) => {
          resHeaders[k] = v;
        });
        let parsed: unknown = text;
        const ct = resHeaders["content-type"] || "";
        if (/json/i.test(ct) || /^\s*[[{]/.test(text)) {
          try {
            parsed = JSON.parse(text);
          } catch {
            /* 保持文本 */
          }
        }
        return {
          statusCode: res.status,
          statusMessage: res.statusText,
          headers: resHeaders,
          body: parsed,
          raw: buf,
          bytes: buf.length,
        };
      })
      .then(
        (resp) => {
          clearTimeout(timer);
          callback(null, resp, resp.body);
        },
        (err) => {
          clearTimeout(timer);
          callback(err instanceof Error ? err : new Error(String(err)));
        }
      );

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  };
}

/** lx.utils：buffer / crypto / zlib（与 LX 桌面版常用接口对齐） */
function createUtils() {
  const hash = (algo: string) => (data: unknown) =>
    nodeCrypto
      .createHash(algo)
      .update(typeof data === "string" ? data : toBuffer(data))
      .digest("hex");

  return {
    buffer: {
      from: (data: any, encoding?: BufferEncoding) => Buffer.from(data, encoding),
      bufToString: (buf: any, format?: BufferEncoding) => toBuffer(buf).toString(format ?? "utf8"),
      byteLength: (str: string, encoding?: BufferEncoding) => Buffer.byteLength(str, encoding),
      concat: (list: Buffer[]) => Buffer.concat(list),
    },
    crypto: {
      md5: hash("md5"),
      sha1: hash("sha1"),
      sha256: hash("sha256"),
      randomBytes: (size: number) => nodeCrypto.randomBytes(Number(size)).toString("hex"),
      aesEncrypt: (buffer: unknown, mode: string, key: unknown, iv?: unknown) => {
        const cipher = nodeCrypto.createCipheriv(mode as any, toBuffer(key), iv ? toBuffer(iv) : null);
        return Buffer.concat([cipher.update(toBuffer(buffer)), cipher.final()]);
      },
      aesDecrypt: (buffer: unknown, mode: string, key: unknown, iv?: unknown) => {
        const decipher = nodeCrypto.createDecipheriv(mode as any, toBuffer(key), iv ? toBuffer(iv) : null);
        return Buffer.concat([decipher.update(toBuffer(buffer)), decipher.final()]);
      },
      rsaEncrypt: (buffer: unknown, key: string) => {
        const pem = key.includes("BEGIN")
          ? key
          : `-----BEGIN PUBLIC KEY-----\n${key}\n-----END PUBLIC KEY-----`;
        const data = toBuffer(buffer);
        // 与 LX 约定一致：左侧补零到 128 字节后做 NO_PADDING 加密
        const padded = data.length < 128 ? Buffer.concat([Buffer.alloc(128 - data.length), data]) : data;
        return nodeCrypto.publicEncrypt(
          { key: pem, padding: nodeCrypto.constants.RSA_NO_PADDING },
          padded
        );
      },
    },
    zlib: {
      inflate: (buf: unknown) =>
        new Promise<Buffer>((resolve, reject) =>
          zlib.inflate(toBuffer(buf), (e, r) => (e ? reject(e) : resolve(r)))
        ),
      deflate: (buf: unknown) =>
        new Promise<Buffer>((resolve, reject) =>
          zlib.deflate(toBuffer(buf), (e, r) => (e ? reject(e) : resolve(r)))
        ),
    },
  };
}

function doLoad(code: string, hash: string): Promise<LxLoadedScript> {
  const meta = parseScriptMeta(code);

  return new Promise<LxLoadedScript>((resolve, reject) => {
    let settled = false;
    let requestHandler: ((ctx: { source: string; action: string; info: unknown }) => unknown) | null = null;
    // 记录脚本最近一次 lx.request 的上游响应，用于在脚本返回空错误时给出可诊断信息
    let lastHttp: { url: string; status: number } | null = null;

    const loaded: LxLoadedScript = {
      hash,
      meta,
      sources: {},
      invoke: (source, action, info) => {
        if (!requestHandler) return Promise.reject(new Error("脚本未注册 request 事件处理器"));
        const handler = requestHandler;
        // 防止初始化请求或上一次调用的 HTTP 状态污染本次诊断
        lastHttp = null;
        return withTimeout(
          Promise.resolve()
            .then(() => handler({ source, action, info }))
            .catch((err: unknown) => {
              const base =
                utilTypes.isNativeError(err) && err.message ? err.message : "音源返回错误（无详细信息）";
              const http = lastHttp
                ? `（上游 HTTP ${lastHttp.status}：${lastHttp.url.slice(0, 160)}）`
                : "";
              throw new Error(`${base}${http}`);
            }),
          INVOKE_TIMEOUT_MS,
          `音源执行 ${action} 超时（${INVOKE_TIMEOUT_MS / 1000}s）`
        );
      },
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(loaded);
    };
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    };

    const lx = {
      version: "2.0.0",
      env: "desktop",
      currentScriptInfo: {
        name: meta.name,
        description: meta.description,
        version: meta.version,
        author: meta.author,
        homepage: meta.homepage,
        rawScript: code,
      },
      EVENT_NAMES: { inited: "inited", request: "request", updateAlert: "updateAlert" },
      on: (eventName: string, handler: unknown) => {
        if (eventName === "request" && typeof handler === "function") {
          requestHandler = handler as typeof requestHandler;
        }
      },
      send: (eventName: string, data: any) => {
        if (eventName === "inited") {
          try {
            loaded.sources = normalizeSources(data?.sources);
            if (!Object.keys(loaded.sources).length) {
              throw new Error("脚本未声明任何可用音源（sources 为空或 key 不合法，应为 kw/kg/tx/wy/mg/local）");
            }
            succeed();
          } catch (e) {
            fail(e instanceof Error ? e : new Error(String(e)));
          }
        } else if (eventName === "updateAlert") {
          loaded.updateAlert = {
            log: String(data?.log ?? "").slice(0, 1024),
            updateUrl: typeof data?.updateUrl === "string" ? data.updateUrl.slice(0, 1024) : undefined,
          };
        }
      },
      request: createLxRequest((url, status) => {
        lastHttp = { url, status };
      }),
      utils: createUtils(),
    };

    const sandbox: Record<string, unknown> = {
      lx,
      console: makeLxConsole(meta.name),
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      Buffer,
      URL,
      URLSearchParams,
      TextEncoder,
      TextDecoder,
      atob,
      btoa,
    };

    const timer = setTimeout(
      () => fail(new Error(`脚本初始化超时（${LOAD_TIMEOUT_MS / 1000}s），未收到 inited 事件`)),
      LOAD_TIMEOUT_MS
    );

    try {
      const context = vm.createContext(sandbox);
      vm.runInContext(`(function () {\n${code}\n})();`, context, {
        filename: `${meta.name}.js`,
        timeout: SYNC_TIMEOUT_MS,
      });
    } catch (err) {
      fail(new Error(`脚本执行错误: ${err instanceof Error ? err.message : String(err)}`));
    }
  });
}

/** 加载 LX 脚本（按内容哈希缓存；初始化失败会移除缓存） */
export function loadLxScript(code: string): Promise<LxLoadedScript> {
  const hash = nodeCrypto.createHash("sha1").update(code).digest("hex");
  const hit = cache.get(hash);
  if (hit) return hit;
  const pending = doLoad(code, hash).catch((err) => {
    cache.delete(hash);
    throw err;
  });
  cache.set(hash, pending);
  return pending;
}

export function qualityCandidates(
  source: LxSourceDef,
  preferred?: string | null
): Array<string | null> {
  if (!source.qualitys.length) return [null];
  // 优先取用户请求音质；随后按高音质到低音质降级
  const order = qualityCandidateOrder(preferred);
  const supported = order.filter((q) => (source.qualitys as string[]).includes(q));
  // 兼容脚本声明了标准集合之外的音质标签，例如 hires24bit / hq / standard
  const extras = source.qualitys.filter((q) => !supported.includes(q));
  // 某些源只声明了更高音质；这种情况下仍应尝试其第一个声明值
  return supported.length ? [...supported, ...extras] : [source.qualitys[0]];
}

export function pickQuality(source: LxSourceDef, preferred?: string | null): string | null {
  return qualityCandidates(source, preferred)[0] ?? null;
}

const QUALITY_ALIASES: Record<string, string> = {
  // LX 官方音质
  "128k": "128k",
  "192k": "192k",
  "320k": "320k",
  flac: "flac",
  flac24bit: "flac24bit",
  // 社区常见扩展音质
  hires: "hires",
  hires24bit: "hires",
  "hi-res": "hires",
  spatial: "spatial",
  atmos: "atmos",
  atmos_plus: "atmos_plus",
  "atmos+": "atmos_plus",
  "atmosplus": "atmos_plus",
  master: "master",
  hq: "320k",
  standard: "128k",
};

function normalizeQualityLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  if (!key) return null;
  return QUALITY_ALIASES[key] ?? key;
}

function findUrl(value: any, depth = 0): string {
  if (depth > 3 || value == null) return "";
  if (typeof value === "string") {
    const text = value.trim();
    if (/^(?:https?:)?\/\//i.test(text)) return text;
    if (/^[{[]/.test(text)) {
      try {
        return findUrl(JSON.parse(text), depth + 1);
      } catch {
        return "";
      }
    }
    return "";
  }
  if (typeof value !== "object") return "";
  for (const key of ["url", "playUrl", "play_url", "musicUrl", "src", "link"]) {
    if (typeof value[key] === "string" && value[key].trim()) return value[key].trim();
  }
  if (typeof value.data === "string" && /^(?:https?:)?\/\//i.test(value.data.trim())) return value.data.trim();
  for (const key of ["data", "body", "result"]) {
    const nested = findUrl(value[key], depth + 1);
    if (nested) return nested;
  }
  return "";
}

export function extractUrl(raw: unknown): string {
  let url = findUrl(raw);
  if (url.startsWith("//")) url = `https:${url}`;
  if (!url) {
    const summary =
      raw == null ? String(raw) : typeof raw === "string" ? raw.slice(0, 100) : JSON.stringify(raw).slice(0, 160);
    throw new Error(
      `洛雪音源脚本未返回音频直链（返回值: ${summary || "空字符串"}；可能是解析服务器不可达、歌曲无版权或原生 ID 不完整）`
    );
  }
  if (!/^https?:\/\//i.test(url) || url.length > 2048) {
    throw new Error(`音源返回的音频地址不合法: ${url.slice(0, 160)}`);
  }

  // 严禁将重定向到了 404 网页的 URL 当作音频直链返回
  if (/music\.163\.com\/404/i.test(url)) {
    throw new Error("歌曲在当前源无可用播放权限（重定向到了 404 页面）");
  }

  // 自动将 http:// 升级为 https://，避免浏览器报 Mixed Content 阻止播放
  if (url.startsWith("http://")) {
    url = url.replace(/^http:\/\//i, "https://");
  }

  return url;
}

/**
 * 调用 musicUrl，并根据用户请求从高到低尝试脚本声明的音质。
 * 例如请求 flac：flac → hires → 320k → 128k；请求 master：master → atmos_plus → … → 128k。
 */
function qualityCandidateOrder(preferred?: string | null): string[] {
  const preferredLabel = normalizeQualityLabel(preferred);
  const start =
    preferredLabel && QUALITY_PRIORITY.includes(preferredLabel as LxQuality)
      ? QUALITY_PRIORITY.indexOf(preferredLabel as LxQuality)
      : QUALITY_PRIORITY.indexOf("320k");
  return QUALITY_PRIORITY.slice(start);
}
export async function requestMusicUrl(
  loaded: LxLoadedScript,
  lxKey: string,
  musicInfo: Record<string, unknown>,
  preferred?: string | null
): Promise<{ url: string; quality: string | null; attempts: Array<{ quality: string | null; error?: string; ms?: number }> }> {
  const source = loaded.sources[lxKey];
  if (!source) throw new Error(`音源「${loaded.meta.name}」未提供 ${lxKey} 源`);
  if (!source.actions.includes("musicUrl")) throw new Error(`音源「${source.name}」不支持 musicUrl`);

  const attempts: Array<{ quality: string | null; error?: string; ms?: number }> = [];
  const candidates = qualityCandidates(source, preferred).slice(0, MAX_ATTEMPTS);
  for (const quality of candidates) {
    const attemptStarted = Date.now();
    try {
      const raw = await withTimeout(
        loaded.invoke(lxKey, "musicUrl", {
          type: quality,
          musicInfo,
        }),
        ATTEMPT_TIMEOUT_MS,
        `音源 ${ATTEMPT_TIMEOUT_MS / 1000}s 内无响应（上游缓慢），已跳过该音质`
      );
      const url = extractUrl(raw);
      attempts.push({ quality, ms: Date.now() - attemptStarted });
      return { url, quality, attempts };
    } catch (error) {
      const errStr = error instanceof Error ? error.message : String(error);
      attempts.push({
        quality,
        error: errStr,
        ms: Date.now() - attemptStarted,
      });

      // 快速跳出：如果上游服务器返回 500、404 或明确的服务不可达，后续音质通常同样失败，不再继续耗时轮询
      if (/500|502|503|404|403|获取失败|未返回音频|超时|不可达|IP被封禁/i.test(errStr)) {
        break;
      }
    }
  }
  const skipped = qualityCandidates(source, preferred).length - MAX_ATTEMPTS;
  if (skipped > 0) {
    attempts.push({ quality: null, error: `其余 ${skipped} 个音质因次数限制未尝试` });
  }

  const detail = attempts
    .map((a) => `${a.quality ?? "default"}: ${a.error || "未知错误"}`)
    .join("；");
  throw new Error(`音源「${loaded.meta.name}」解析失败（${detail}）`);
}

/** 调用 lyric（LX 规范：仅当源声明 lyric 动作时可用，通常为 local 源） */
export async function requestLyric(
  loaded: LxLoadedScript,
  lxKey: string,
  musicInfo: Record<string, unknown>
): Promise<LxLyricResult | null> {
  const source = loaded.sources[lxKey];
  if (!source || !source.actions.includes("lyric")) return null;
  const raw: any = await loaded.invoke(lxKey, "lyric", { musicInfo });
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    lyric: s(raw?.lyric),
    tlyric: s(raw?.tlyric),
    rlyric: s(raw?.rlyric),
    lxlyric: s(raw?.lxlyric),
  };
}
