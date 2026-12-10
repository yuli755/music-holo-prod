/**
 * 端侧诊断账本
 * ------------------------------------------------------------------
 * 背景：安卓端反馈「有时取不到歌曲资料，导致整条解析链走不下去」。
 * 这句话在代码里没有一个可计数的落点 —— 哪一步失败、失败几次、
 * 是不是同一个端点连续挂，全靠用户口述。
 *
 * 做法：采集与解析每次尝试都落一条记录（环形缓冲，上限 200 条），
 * 设置页可一键导出 JSON。记录只含端点名、状态码、耗时、错误摘要，
 * **不记录完整 URL（含签名参数）、不记录账号信息**。
 *
 * 本模块的核心逻辑是零依赖纯函数（可 Node 直跑测试），
 * localStorage 读写集中在文件末尾，且 storage 可注入。
 */

export type DiagnosticScope = "catalog" | "resolve" | "channel";

export interface DiagnosticEntry {
  /** epoch 毫秒 */
  t: number;
  scope: DiagnosticScope;
  /** 端点标识，如 netease.search / qq.search.shc / channel.gd.740 */
  op: string;
  ok: boolean;
  /** 该次尝试耗时（毫秒） */
  ms: number;
  /** HTTP 状态码；网络层失败时缺省 */
  status?: number;
  /** 错误摘要，已截断、已去掉 URL 查询串 */
  error?: string;
}

export interface DiagnosticSummaryRow {
  scope: DiagnosticScope;
  op: string;
  total: number;
  ok: number;
  rate: string;
  avgMs: number;
  maxMs: number;
  errors: string[];
}

export const DIAGNOSTIC_LIMIT = 200;
export const DIAGNOSTIC_STORAGE_KEY = "music-holo-diagnostics";

const MAX_ERROR_LEN = 120;

/**
 * 清洗一段可能被写入账本的文本。
 *
 * 为什么必须去掉查询串：上游直链和接口地址都带签名/令牌参数
 * （网易云的 vuutv、聚合服务的 key 等）。账本是给用户导出排障用的，
 * 不能因为随手导出把一个可用直链或密钥带出去。
 */
export function sanitizeDiagText(value: unknown, max = MAX_ERROR_LEN): string {
  const raw = typeof value === "string" ? value : value == null ? "" : String(value);
  const noQuery = raw.replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, "$1");
  const noToken = noQuery.replace(/\b(token|key|sign|vuutv|auth)=[^\s&]*/gi, "$1=***");
  return noToken.length > max ? `${noToken.slice(0, max)}…` : noToken;
}

/** 创建一条规范化的账本记录；非数值字段一律兜底，保证导出的 JSON 结构稳定 */
export function normalizeEntry(
  input: {
    scope: DiagnosticScope;
    op: string;
    ok: boolean;
    ms?: number;
    status?: number;
    error?: string;
  },
  now = Date.now()
): DiagnosticEntry {
  const entry: DiagnosticEntry = {
    t: Number.isFinite(now) ? now : Date.now(),
    scope: input.scope,
    op: sanitizeDiagText(input.op, 48) || "unknown",
    ok: !!input.ok,
    ms: Math.max(0, Math.round(Number(input.ms) || 0)),
  };
  if (Number.isFinite(Number(input.status)) && Number(input.status) > 0) {
    entry.status = Math.round(Number(input.status));
  }
  if (input.error) entry.error = sanitizeDiagText(input.error);
  return entry;
}

/**
 * 追加一条记录，超出容量时从最旧的开始丢（FIFO）。
 * 返回新数组，不修改入参 —— 便于在 React 状态里安全使用。
 */
export function pushEntry(
  list: readonly DiagnosticEntry[],
  entry: DiagnosticEntry,
  limit = DIAGNOSTIC_LIMIT
): DiagnosticEntry[] {
  const cap = Math.max(1, Math.floor(limit) || DIAGNOSTIC_LIMIT);
  const next = [...list, entry];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

const SCOPES: ReadonlySet<string> = new Set(["catalog", "resolve", "channel"]);

/** 解析从存储读回的原始数组：坏数据逐条丢弃，不让一条脏记录拖垮整本账 */
export function parseLedger(raw: unknown): DiagnosticEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: DiagnosticEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const value = item as Record<string, unknown>;
    const scope = String(value.scope || "");
    if (!SCOPES.has(scope)) continue;
    const op = sanitizeDiagText(value.op, 48);
    if (!op) continue;
    const entry: DiagnosticEntry = {
      t: Number(value.t) || 0,
      scope: scope as DiagnosticScope,
      op,
      ok: value.ok === true,
      ms: Math.max(0, Math.round(Number(value.ms) || 0)),
    };
    if (Number(value.status) > 0) entry.status = Math.round(Number(value.status));
    if (value.error) entry.error = sanitizeDiagText(value.error);
    out.push(entry);
  }
  return out;
}

/** 按 scope + op 汇总成功率：回答「到底是哪个端点在挂」 */
export function summarize(entries: readonly DiagnosticEntry[]): DiagnosticSummaryRow[] {
  const groups = new Map<string, DiagnosticEntry[]>();
  for (const entry of entries) {
    const key = `${entry.scope}|${entry.op}`;
    const bucket = groups.get(key);
    if (bucket) bucket.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups.entries()]
    .map(([key, rows]) => {
      const [scope, op] = key.split("|");
      const ok = rows.filter((r) => r.ok).length;
      const total = rows.length;
      const msSum = rows.reduce((sum, r) => sum + r.ms, 0);
      return {
        scope: scope as DiagnosticScope,
        op,
        total,
        ok,
        rate: total ? `${Math.round((ok / total) * 100)}%` : "0%",
        avgMs: total ? Math.round(msSum / total) : 0,
        maxMs: rows.reduce((max, r) => Math.max(max, r.ms), 0),
        errors: [...new Set(rows.filter((r) => r.error).map((r) => r.error as string))].slice(0, 3),
      };
    })
    .sort((a, b) => a.scope.localeCompare(b.scope) || a.op.localeCompare(b.op));
}

/** 导出账本 JSON；包含版本与生成时间，方便用户回传后对齐**
 *  （注意：仍不含任何 URL / 账号信息，见 sanitizeDiagText） */
export function exportLedger(
  entries: readonly DiagnosticEntry[],
  meta: { appVersion?: string; platform?: string } = {}
): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      appVersion: meta.appVersion || "",
      platform: meta.platform || "",
      summary: summarize(entries),
      entries,
    },
    null,
    2
  );
}

/* ============================ 存储接线 ============================ */

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readLedger(storage: StorageLike | null = defaultStorage()): DiagnosticEntry[] {
  if (!storage) return [];
  try {
    return parseLedger(JSON.parse(storage.getItem(DIAGNOSTIC_STORAGE_KEY) || "[]"));
  } catch {
    return [];
  }
}

export function writeLedger(
  entries: readonly DiagnosticEntry[],
  storage: StorageLike | null = defaultStorage()
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(DIAGNOSTIC_STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch {
    // 配额满时账本不是必须保留的数据：丢弃而不是拖垮主流程
    return false;
  }
}

/** 记录一次尝试。任何异常都吞掉 —— 诊断绝不能让业务失败 */
export function recordDiagnostic(
  input: Parameters<typeof normalizeEntry>[0],
  storage: StorageLike | null = defaultStorage()
): void {
  try {
    const next = pushEntry(readLedger(storage), normalizeEntry(input));
    writeLedger(next, storage);
  } catch {
    /* 诊断是旁路，任何失败都不影响采集/解析 */
  }
}

export function clearLedger(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.removeItem(DIAGNOSTIC_STORAGE_KEY);
  } catch {
    /* 忽略 */
  }
}

/** 包一层计时器：把一段异步逻辑的执行结果统一记成一条账 */
export async function measureDiagnostic<T>(
  scope: DiagnosticScope,
  op: string,
  run: () => Promise<T>,
  classify?: (value: T) => { ok: boolean; status?: number; error?: string },
  storage: StorageLike | null = defaultStorage()
): Promise<T> {
  const started = Date.now();
  try {
    const value = await run();
    const verdict = classify ? classify(value) : { ok: true as const };
    recordDiagnostic(
      { scope, op, ok: verdict.ok, ms: Date.now() - started, status: verdict.status, error: verdict.error },
      storage
    );
    return value;
  } catch (err) {
    recordDiagnostic(
      {
        scope,
        op,
        ok: false,
        ms: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      },
      storage
    );
    throw err;
  }
}
