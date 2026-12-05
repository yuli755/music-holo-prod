/**
 * 目录持久缓存
 * ------------------------------------------------------------------
 * 背景：APK 是静态导出的，发现页/搜索每次都要直连上游。
 * 上游偶发失败时页面直接空白，用户体感就是「产品瘫痪」。
 *
 * 策略（与方案文档一致，已确认）：
 *   - 新鲜期 6 小时：命中即返回，后台静默刷新；
 *   - 陈旧期 7 天：网络失败时降级展示，UI 标注「缓存」；
 *   - 每平台最多 200 条；
 *   - 额外总字节预算（localStorage 通常只有 5~10MB，目录缓存不能挤占收藏与歌单）。
 *
 * 纯函数核心 + 可注入 storage，便于 Node 直跑测试。
 */

export interface CatalogCacheEntry<T = unknown> {
  /** 写入时间（epoch ms） */
  t: number;
  /** 结构版本：将来缓存结构变化时整体作废 */
  v: 1;
  platform: string;
  op: string;
  /** 估算体积（JSON 字符数），用于总预算裁剪 */
  size: number;
  data: T;
}

export type CatalogCacheStore = Record<string, CatalogCacheEntry>;

export type CatalogCacheHit<T = unknown> = {
  data: T;
  ageMs: number;
  fresh: boolean;
};

export const FRESH_MS = 6 * 60 * 60 * 1000;
export const STALE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_ENTRIES_PER_PLATFORM = 200;
/** 总预算 1.5MB 字符：留足空间给收藏/歌单/历史/诊断账本 */
export const MAX_TOTAL_BYTES = 1_500_000;
export const CATALOG_CACHE_KEY = "music-holo-catalog-cache";

/** 生成缓存键：平台 + 操作 + 参数，参数顺序由调用方固定 */
export function cacheKey(platform: string, op: string, params = ""): string {
  return `${platform}|${op}|${params}`;
}

function estimateSize(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
}

/** 读取一条缓存；超出陈旧期视为不存在 */
export function readEntry<T = unknown>(
  store: CatalogCacheStore,
  key: string,
  now = Date.now()
): CatalogCacheHit<T> | null {
  const entry = store[key];
  if (!entry || entry.v !== 1 || !entry.t) return null;
  const ageMs = Math.max(0, now - entry.t);
  if (ageMs > STALE_MS) return null;
  return { data: entry.data as T, ageMs, fresh: ageMs <= FRESH_MS };
}

/**
 * 写入一条缓存，返回新 store（不修改入参）。
 *
 * 裁剪顺序（在 pruneStore 中）：
 *   1. 丢弃超过陈旧期的条目；
 *   2. 每个平台只保留最新的 MAX_ENTRIES_PER_PLATFORM 条；
 *   3. 总量超过字节预算时，从最旧的开始丢。
 *
 * 性能约束：一次搜索会写 4 个平台，若每次都全量裁剪（遍历 + 两次排序），
 * store 越大越慢。这里先做一次 O(n) 统计，只有真正越线时才排序裁剪；
 * 常规写入是 O(n) 拷贝，不触发排序。
 */
const PRUNE_GUARD = MAX_ENTRIES_PER_PLATFORM * 4 + 20;

export function writeEntry(
  store: CatalogCacheStore,
  input: { platform: string; op: string; key: string; data: unknown },
  now = Date.now()
): CatalogCacheStore {
  const entry: CatalogCacheEntry = {
    t: now,
    v: 1,
    platform: input.platform,
    op: input.op,
    size: estimateSize(input.data),
    data: input.data,
  };
  const next: CatalogCacheStore = { ...store, [input.key]: entry };

  let count = 0;
  let bytes = 0;
  let samePlatform = 0;
  for (const item of Object.values(next)) {
    count += 1;
    bytes += item.size;
    if (item.platform === input.platform) samePlatform += 1;
  }
  const overLimit =
    samePlatform > MAX_ENTRIES_PER_PLATFORM || bytes > MAX_TOTAL_BYTES || count > PRUNE_GUARD;
  return overLimit ? pruneStore(next, now) : next;
}

export function pruneStore(
  store: CatalogCacheStore,
  now = Date.now(),
  limits: { perPlatform?: number; totalBytes?: number } = {}
): CatalogCacheStore {
  const perPlatform = limits.perPlatform ?? MAX_ENTRIES_PER_PLATFORM;
  const totalBytes = limits.totalBytes ?? MAX_TOTAL_BYTES;

  // 1) 过期整体丢弃
  const alive: Array<[string, CatalogCacheEntry]> = Object.entries(store).filter(
    ([, entry]) => entry && entry.v === 1 && now - entry.t <= STALE_MS
  );

  // 2) 每平台数量上限：按时间倒序保留最新
  const byPlatform = new Map<string, Array<[string, CatalogCacheEntry]>>();
  for (const item of alive) {
    const list = byPlatform.get(item[1].platform) || [];
    list.push(item);
    byPlatform.set(item[1].platform, list);
  }
  const kept: Array<[string, CatalogCacheEntry]> = [];
  for (const list of byPlatform.values()) {
    list.sort((a, b) => b[1].t - a[1].t);
    kept.push(...list.slice(0, perPlatform));
  }

  // 3) 总字节预算：最旧的先丢
  kept.sort((a, b) => b[1].t - a[1].t);
  let total = kept.reduce((sum, [, entry]) => sum + entry.size, 0);
  let index = kept.length - 1;
  while (total > totalBytes && index >= 0) {
    total -= kept[index][1].size;
    kept.pop();
    index -= 1;
  }

  return Object.fromEntries(kept);
}

/** 宽容解析存储内容：坏条目丢弃 */
export function parseStore(raw: unknown): CatalogCacheStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: CatalogCacheStore = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const item = value as Record<string, unknown>;
    if (Number(item.v) !== 1 || !Number(item.t)) continue;
    out[key] = {
      t: Number(item.t),
      v: 1,
      platform: String(item.platform || "unknown"),
      op: String(item.op || "unknown"),
      size: Math.max(0, Math.floor(Number(item.size) || 0)),
      data: item.data,
    };
  }
  return out;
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

/** 进程内镜像：避免每次读写都 JSON.parse 整个 store */
let memoryStore: CatalogCacheStore | null = null;

function getStore(storage: StorageLike | null): CatalogCacheStore {
  if (memoryStore) return memoryStore;
  try {
    const raw = storage?.getItem(CATALOG_CACHE_KEY);
    memoryStore = raw ? parseStore(JSON.parse(raw)) : {};
  } catch {
    memoryStore = {};
  }
  return memoryStore;
}

/** 测试/设置页清缓存用：重置进程内镜像 */
export function resetCatalogCacheMemory(): void {
  memoryStore = null;
}

export function loadCatalogCache(storage: StorageLike | null = defaultStorage()): CatalogCacheStore {
  return getStore(storage);
}

export function readCached<T = unknown>(
  key: string,
  now = Date.now(),
  storage: StorageLike | null = defaultStorage()
): CatalogCacheHit<T> | null {
  return readEntry<T>(getStore(storage), key, now);
}

/**
 * 写回 localStorage 的防抖延迟。
 *
 * 一次「全平台搜索」会连续写 4 条缓存；若每条都 JSON.stringify 整个 store
 * （最大 1.5MB），低端机会出现可感知的卡顿。内存镜像立即更新，
 * 落盘合并到一次，最多丢 800ms 内的缓存更新（缓存非关键数据，可接受）。
 */
const FLUSH_DELAY_MS = 800;

let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushStorage: StorageLike | null = null;

function flushNow(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!flushStorage || !memoryStore) return;
  try {
    // 空缓存不落盘：直接移除键，避免留下 "{}" 掩盖「已清空」的语义
    if (!Object.keys(memoryStore).length) {
      flushStorage.removeItem(CATALOG_CACHE_KEY);
      return;
    }
    flushStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(memoryStore));
  } catch {
    // 配额不足：放弃缓存，不影响主流程
    memoryStore = null;
  }
}

function scheduleFlush(storage: StorageLike | null): void {
  flushStorage = storage ?? flushStorage;
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushNow();
  }, FLUSH_DELAY_MS);
}

export function writeCached(
  input: { platform: string; op: string; key: string; data: unknown },
  storage: StorageLike | null = defaultStorage()
): void {
  try {
    memoryStore = writeEntry(getStore(storage), input);
    scheduleFlush(storage);
  } catch {
    // 写入失败时保留旧镜像，下次读取仍可用
  }
}

/** 立即落盘（页面隐藏 / 清缓存前调用） */
export function flushCatalogCache(storage: StorageLike | null = defaultStorage()): void {
  flushStorage = storage ?? flushStorage;
  flushNow();
}

export function clearCatalogCache(storage: StorageLike | null = defaultStorage()): void {
  // 先取消待写回：否则清空后 800ms 的定时器会把旧数据又写回去
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  memoryStore = {};
  try {
    storage?.removeItem(CATALOG_CACHE_KEY);
  } catch {
    /* 忽略 */
  }
}
