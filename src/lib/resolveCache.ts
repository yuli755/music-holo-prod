/**
 * 解析结果短期缓存（端侧）
 * ------------------------------------------------------------------
 * 背景：单曲循环、上下曲切回同一首、失败后重试，都会在几分钟内
 * 对同一首歌反复解析；每个上游直链只有 20~30 分钟有效期，
 * 但几分钟内重复解析只会白白撞限流。
 *
 * 策略：
 *   - TTL 8 分钟（取直链有效期约 1/3，宁可在临界点多解析一次，
 *     也不把失效链接交给播放器）；
 *   - 最多 60 条，FIFO 淘汰；
 *   - 只缓存可播放结果，失败不缓存（下次应该重试）。
 *
 * 纯函数 + 可注入 storage。
 */

import type { ResolvedAudioResult } from "@/types/music";

export interface ResolveCacheRecord {
  t: number;
  data: Pick<
    ResolvedAudioResult,
    "url" | "quality" | "sourceName" | "engine" | "candidates" | "probed" | "substitute"
  >;
}

export type ResolveCacheStore = Record<string, ResolveCacheRecord>;

export const RESOLVE_CACHE_TTL_MS = 8 * 60 * 1000;
export const RESOLVE_CACHE_MAX = 60;
export const RESOLVE_CACHE_KEY = "music-holo-resolve-cache";

/**
 * 缓存键：平台 + ID + 音质，并带上音源选择。
 * 用户切了音源或策略后，旧结果不能冒充新选择 —— 那会让「换源」看起来失效。
 */
export function resolveCacheKey(
  platform: string,
  id: string,
  quality: string,
  sourceId?: number | null,
  mode?: string
): string {
  return `${platform}|${id}|${quality}|${sourceId ?? "auto"}|${mode ?? "auto"}`;
}

export function readResolveCache<T = ResolvedAudioResult>(
  store: ResolveCacheStore,
  key: string,
  now = Date.now()
): { data: T; ageMs: number } | null {
  const record = store[key];
  if (!record || !Number(record.t)) return null;
  const ageMs = Math.max(0, now - record.t);
  if (ageMs > RESOLVE_CACHE_TTL_MS) return null;
  return { data: record.data as T, ageMs };
}

export function writeResolveCache(
  store: ResolveCacheStore,
  key: string,
  data: ResolvedAudioResult,
  now = Date.now()
): ResolveCacheStore {
  if (!data?.url) return store;
  const record: ResolveCacheRecord = {
    t: now,
    data: {
      url: data.url,
      quality: data.quality,
      sourceName: data.sourceName,
      engine: data.engine,
      candidates: data.candidates,
      probed: data.probed,
      substitute: data.substitute,
    },
  };
  const next: ResolveCacheStore = { ...store, [key]: record };
  const entries = Object.entries(next).filter(([, r]) => now - r.t <= RESOLVE_CACHE_TTL_MS);
  entries.sort((a, b) => b[1].t - a[1].t);
  return Object.fromEntries(entries.slice(0, RESOLVE_CACHE_MAX));
}

export function parseResolveCache(raw: unknown): ResolveCacheStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: ResolveCacheStore = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const item = value as Record<string, unknown>;
    const data = item.data as Record<string, unknown> | undefined;
    if (!data || typeof data.url !== "string" || !data.url.startsWith("http")) continue;
    out[key] = {
      t: Number(item.t) || 0,
      data: {
        url: data.url,
        quality: typeof data.quality === "string" ? data.quality : undefined,
        sourceName: typeof data.sourceName === "string" ? data.sourceName : undefined,
        engine: typeof data.engine === "string" ? (data.engine as ResolvedAudioResult["engine"]) : undefined,
        candidates: Array.isArray(data.candidates)
          ? (data.candidates as ResolvedAudioResult["candidates"])
          : undefined,
        probed: data.probed === true,
        substitute: data.substitute as ResolvedAudioResult["substitute"],
      },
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

let memory: ResolveCacheStore | null = null;

function getStore(storage: StorageLike | null): ResolveCacheStore {
  if (memory) return memory;
  try {
    memory = parseResolveCache(JSON.parse(storage?.getItem(RESOLVE_CACHE_KEY) || "{}"));
  } catch {
    memory = {};
  }
  return memory;
}

export function loadResolveCached(
  key: string,
  now = Date.now(),
  storage: StorageLike | null = defaultStorage()
): ResolvedAudioResult | null {
  const hit = readResolveCache<ResolvedAudioResult>(getStore(storage), key, now);
  return hit?.data ?? null;
}

export function saveResolveCached(
  key: string,
  data: ResolvedAudioResult,
  storage: StorageLike | null = defaultStorage()
): void {
  try {
    const next = writeResolveCache(getStore(storage), key, data);
    memory = next;
    storage?.setItem(RESOLVE_CACHE_KEY, JSON.stringify(next));
  } catch {
    memory = null;
  }
}

export function clearResolveCache(storage: StorageLike | null = defaultStorage()): void {
  memory = {};
  try {
    storage?.removeItem(RESOLVE_CACHE_KEY);
  } catch {
    /* 忽略 */
  }
}
