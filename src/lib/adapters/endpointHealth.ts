/**
 * 端点健康度与选择
 * ------------------------------------------------------------------
 * 背景：每个平台的目录接口目前只有一个主端点（QQ 的备用端点 c.y.qq.com
 * 实测已稳定 500）。端点一旦被限流或临时挂掉，整个平台就不可用。
 *
 * 做法：为每个「逻辑操作」登记多个端点候选，按健康度排序：
 *   - 连续失败达到阈值 → 进入冷却，排在最后；
 *   - 冷却按失败次数指数增长（60s → 2min → 4min …，上限 10min）；
 *   - 任意一次成功即清零。
 *
 * 冷却中的端点不是永久拉黑：其他端点全挂时仍会尝试它
 * （「全部不可用」比「顺序不理想」更糟）。
 *
 * 纯函数模块，storage 可注入，便于 Node 直跑测试。
 */

export interface EndpointHealth {
  /** 当前连续失败次数 */
  fails: number;
  /** 冷却截止时间（epoch ms）；0 表示不在冷却 */
  cooldownUntil: number;
  lastOkAt?: number;
  lastFailAt?: number;
}

export type HealthStore = Record<string, EndpointHealth>;

/** 连续失败几次后进入冷却 */
export const FAIL_THRESHOLD = 2;
export const BASE_COOLDOWN_MS = 60_000;
export const MAX_COOLDOWN_MS = 10 * 60_000;

const EMPTY: EndpointHealth = { fails: 0, cooldownUntil: 0 };

export function getHealth(store: HealthStore, id: string): EndpointHealth {
  return store[id] ?? EMPTY;
}

export function isCoolingDown(store: HealthStore, id: string, now = Date.now()): boolean {
  return getHealth(store, id).cooldownUntil > now;
}

/**
 * 记录一次结果，返回新的健康表（不修改入参）。
 *
 * 冷却时长 = BASE * 2^(fails - FAIL_THRESHOLD)，封顶 MAX。
 * 这样偶发的一次失败不会立刻把端点踢出优先队列；
 * 连续失败才逐步加长冷却，恢复后自动回归。
 */
export function recordOutcome(
  store: HealthStore,
  id: string,
  ok: boolean,
  now = Date.now()
): HealthStore {
  const prev = getHealth(store, id);
  if (ok) {
    return { ...store, [id]: { fails: 0, cooldownUntil: 0, lastOkAt: now } };
  }
  const fails = prev.fails + 1;
  const health: EndpointHealth = { fails, cooldownUntil: 0, lastOkAt: prev.lastOkAt, lastFailAt: now };
  if (fails >= FAIL_THRESHOLD) {
    const exponent = Math.max(0, fails - FAIL_THRESHOLD);
    health.cooldownUntil = now + Math.min(MAX_COOLDOWN_MS, BASE_COOLDOWN_MS * 2 ** exponent);
  }
  return { ...store, [id]: health };
}

/**
 * 按健康度排序端点。
 *
 * 排序键（升序）：
 *   1. 是否冷却中（可用在前）；
 *   2. 原始登记顺序（显式优先级，例如主端点在前）。
 * 结果始终包含全部端点 —— 调用方按顺序尝试即可。
 */
export function orderEndpoints<T extends { id: string }>(
  endpoints: readonly T[],
  store: HealthStore,
  now = Date.now()
): T[] {
  return endpoints
    .map((endpoint, index) => ({ endpoint, index, cooling: isCoolingDown(store, endpoint.id, now) }))
    .sort((a, b) => Number(a.cooling) - Number(b.cooling) || a.index - b.index)
    .map((item) => item.endpoint);
}

/** 清理长期不活跃的健康记录，避免存储无限增长 */
export function pruneHealth(store: HealthStore, now = Date.now(), ttlMs = 24 * 60 * 60 * 1000): HealthStore {
  const next: HealthStore = {};
  for (const [id, health] of Object.entries(store)) {
    const last = Math.max(health.lastOkAt ?? 0, health.lastFailAt ?? 0, health.cooldownUntil);
    if (now - last < ttlMs) next[id] = health;
  }
  return next;
}

/* ============================ 存储接线 ============================ */

export const HEALTH_STORAGE_KEY = "music-holo-endpoint-health";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** 宽容解析：坏条目丢弃，数值兜底 */
export function parseHealth(raw: unknown): HealthStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: HealthStore = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const item = value as Record<string, unknown>;
    const health: EndpointHealth = {
      fails: Math.max(0, Math.floor(Number(item.fails) || 0)),
      cooldownUntil: Math.max(0, Number(item.cooldownUntil) || 0),
    };
    if (Number(item.lastOkAt) > 0) health.lastOkAt = Number(item.lastOkAt);
    if (Number(item.lastFailAt) > 0) health.lastFailAt = Number(item.lastFailAt);
    out[String(id)] = health;
  }
  return out;
}

export function loadHealth(storage: StorageLike | null = defaultStorage()): HealthStore {
  if (!storage) return {};
  try {
    return parseHealth(JSON.parse(storage.getItem(HEALTH_STORAGE_KEY) || "{}"));
  } catch {
    return {};
  }
}

export function saveHealth(store: HealthStore, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(HEALTH_STORAGE_KEY, JSON.stringify(pruneHealth(store)));
  } catch {
    /* 健康度是旁路信息，写不进去不影响主流程 */
  }
}
