/**
 * 云同步客户端（P0 第 3 步）
 * ------------------------------------------------------------------
 * 四态：synced（已同步）/ syncing（同步中）/ offline（离线）/ failed（失败可重试）。
 *
 * 数据口径：
 * - 偏好：字段级 last-write-wins。本地改动累积为 patch，推送后服务端在自身副本上
 *   逐字段覆盖；拉取时服务端副本与本地 patch 合并回本地，保证多端收敛。
 * - 背景图：客户端全量替换。推送前先按 id 合并服务端缓存与本地改动，再整体上送。
 * - 播放记录：服务端权威。离线期间播放只入队（localStorage 持久化），
 *   恢复网络后按序补录，服务端合并窗口自然吸收重复。
 *
 * 本模块不直接依赖 React / window，存储与 fetch 均可注入，便于单测。
 */

export type SyncState = "synced" | "syncing" | "offline" | "failed";
export type SyncCategory = "settings" | "bgImages" | "playRecords";

export const SYNC_CATEGORIES: readonly SyncCategory[] = ["settings", "bgImages", "playRecords"];

/** 离线队列 / 服务端缓存的 localStorage 键 */
export const SYNC_QUEUE_KEY = "mh_sync_queue_v1";
export const SYNC_SERVER_CACHE_KEY = "mh_sync_server_v1";

export interface BgImageItem {
  id?: number;
  name: string;
  dataUrl: string;
  sortOrder: number;
}

export interface QueuedPlayRecord {
  platform: string;
  trackData: unknown;
  playedAt: string;
  playCount: number;
}

export interface SyncQueue {
  /** 待推送的偏好 patch（字段级） */
  settingsPatch: Record<string, unknown> | null;
  /** 待推送的背景图全量集合（含服务端缓存合并结果） */
  bgImages: BgImageItem[] | null;
  /** 待补录的播放记录（按入队时间排序） */
  playRecords: QueuedPlayRecord[];
}

export interface ServerCache {
  settings: Record<string, unknown>;
  bgImages: BgImageItem[];
}

/* ============================ 纯函数（可单测） ============================ */

/**
 * 偏好冲突合并：字段级 last-write-wins。
 * patch 中显式出现的字段覆盖服务端副本，未出现的字段保持服务端值。
 */
export function mergeSettingsPatch(
  server: Record<string, unknown>,
  patch: Record<string, unknown>
): Record<string, unknown> {
  return { ...server, ...patch };
}

/** 背景图按 id 合并：同 id 以本地改动为准，服务端独有项保留，本地新增项追加 */
export function mergeBgImages(
  server: BgImageItem[],
  local: BgImageItem[]
): BgImageItem[] {
  const byId = new Map<number, BgImageItem>();
  for (const img of server) byId.set(img.id ?? -1, { ...img });
  for (const img of local) {
    if (img.id != null && byId.has(img.id)) {
      byId.set(img.id, { ...byId.get(img.id), ...img });
    } else {
      // 本地新增（无 id 或 id 不在服务端缓存中）：用负序占位，推送后由服务端分配
      byId.set(-1 - byId.size, { ...img });
    }
  }
  return [...byId.values()].sort((a, b) => a.sortOrder - b.sortOrder);
}

/** 指数退避：2^attempt 秒，封顶 30s，避免失败风暴 */
export function nextRetryDelayMs(attempt: number): number {
  return Math.min(30_000, 1_000 * 2 ** Math.max(0, attempt));
}

export function emptyQueue(): SyncQueue {
  return { settingsPatch: null, bgImages: null, playRecords: [] };
}

/* ============================ 存储抽象 ============================ */

export interface SyncStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): SyncStorage | null {
  if (typeof window === "undefined" || !window.localStorage) return null;
  return window.localStorage;
}

function readQueue(storage: SyncStorage | null): SyncQueue {
  if (!storage) return emptyQueue();
  try {
    const raw = storage.getItem(SYNC_QUEUE_KEY);
    if (!raw) return emptyQueue();
    const parsed = JSON.parse(raw) as Partial<SyncQueue>;
    return {
      settingsPatch: parsed.settingsPatch ?? null,
      bgImages: parsed.bgImages ?? null,
      playRecords: Array.isArray(parsed.playRecords) ? parsed.playRecords : [],
    };
  } catch {
    return emptyQueue();
  }
}

function writeQueue(storage: SyncStorage | null, queue: SyncQueue): void {
  if (!storage) return;
  try {
    storage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    /* 配额满等异常不阻断同步状态机 */
  }
}

function readServerCache(storage: SyncStorage | null): ServerCache {
  if (!storage) return { settings: {}, bgImages: [] };
  try {
    const raw = storage.getItem(SYNC_SERVER_CACHE_KEY);
    if (!raw) return { settings: {}, bgImages: [] };
    const parsed = JSON.parse(raw) as Partial<ServerCache>;
    return {
      settings: (parsed.settings ?? {}) as Record<string, unknown>,
      bgImages: Array.isArray(parsed.bgImages) ? parsed.bgImages : [],
    };
  } catch {
    return { settings: {}, bgImages: [] };
  }
}

function writeServerCache(storage: SyncStorage | null, cache: ServerCache): void {
  if (!storage) return;
  try {
    storage.setItem(SYNC_SERVER_CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* 同上 */
  }
}

/* ============================ 同步管理器 ============================ */

export interface SyncManagerDeps {
  storage?: SyncStorage | null;
  fetchJson?: (url: string, init?: RequestInit) => Promise<{ status: number; json: any }>;
  /** 拉取服务端偏好后落地本地（由调用方注入 settings.saveSettings） */
  applyLocalSettings?: (settings: Record<string, unknown>) => void;
  /** 定时器注入（测试用） */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

type Listener = (states: Record<SyncCategory, SyncState>) => void;

/**
 * 同步状态机。
 * 用法：浏览器端 new SyncManager() 后调用 init()（挂在线/离线监听并触发首次拉取），
 * 业务侧在设置保存、背景图变更、播放记录失败时调用 markSettingsDirty /
 * pushBgImages / enqueuePlayRecord。
 */
export class SyncManager {
  private storage: SyncStorage | null;
  private fetchJson: (url: string, init?: RequestInit) => Promise<{ status: number; json: any }>;
  private applyLocalSettings: (settings: Record<string, unknown>) => void;
  private setTimer: (fn: () => void, ms: number) => unknown;
  private clearTimer: (handle: unknown) => void;

  private states: Record<SyncCategory, SyncState> = {
    settings: "synced",
    bgImages: "synced",
    playRecords: "synced",
  };
  private listeners = new Set<Listener>();
  private retryTimer: unknown = null;
  private retryAttempt = 0;
  private online = typeof navigator === "undefined" ? true : navigator.onLine !== false;

  constructor(deps: SyncManagerDeps = {}) {
    this.storage = deps.storage === undefined ? defaultStorage() : deps.storage;
    this.fetchJson =
      deps.fetchJson ??
      (async (url: string, init?: RequestInit) => {
        const res = await fetch(url, {
          ...init,
          signal: AbortSignal.timeout(15_000),
          headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
        });
        const json = await res.json().catch(() => null);
        return { status: res.status, json };
      });
    this.applyLocalSettings = deps.applyLocalSettings ?? (() => {});
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  getStates(): Record<SyncCategory, SyncState> {
    return { ...this.states };
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.getStates());
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snapshot = this.getStates();
    for (const fn of this.listeners) fn(snapshot);
  }

  private setState(category: SyncCategory, state: SyncState): void {
    if (this.states[category] === state) return;
    this.states[category] = state;
    this.emit();
  }

  /* ---------- 在线/离线 ---------- */

  setOnline(online: boolean): void {
    if (this.online === online) return;
    this.online = online;
    if (online) {
      this.retryAttempt = 0;
      this.clearTimerFn();
      void this.flush();
    } else {
      for (const cat of SYNC_CATEGORIES) {
        const queue = readQueue(this.storage);
        const hasWork =
          (cat === "settings" && !!queue.settingsPatch) ||
          (cat === "bgImages" && !!queue.bgImages) ||
          (cat === "playRecords" && queue.playRecords.length > 0);
        if (hasWork) this.setState(cat, "offline");
      }
    }
  }

  /** 浏览器端挂接 online/offline 事件并触发首次拉取 */
  init(): void {
    if (typeof window === "undefined") return;
    window.addEventListener("online", () => this.setOnline(true));
    window.addEventListener("offline", () => this.setOnline(false));
    this.setOnline(navigator.onLine !== false);
    void this.pull();
  }

  /* ---------- 业务入口 ---------- */

  /** 设置保存后标记 dirty：累积字段级 patch，联网后推送 */
  markSettingsDirty(patch: Record<string, unknown>): void {
    const queue = readQueue(this.storage);
    queue.settingsPatch = { ...(queue.settingsPatch ?? {}), ...patch };
    writeQueue(this.storage, queue);
    if (this.online) this.setState("settings", "syncing");
    void this.flush("settings");
  }

  /** 背景图变更：与服务端缓存合并后整集待推 */
  pushBgImages(images: BgImageItem[]): void {
    const cache = readServerCache(this.storage);
    const merged = mergeBgImages(cache.bgImages, images);
    const queue = readQueue(this.storage);
    queue.bgImages = merged;
    writeQueue(this.storage, queue);
    if (this.online) this.setState("bgImages", "syncing");
    void this.flush("bgImages");
  }

  /** 播放记录上报失败（离线/超时）时入队，联网后补录 */
  enqueuePlayRecord(platform: string, trackData: unknown, playCount = 1): void {
    const queue = readQueue(this.storage);
    queue.playRecords.push({
      platform,
      trackData,
      playedAt: new Date().toISOString(),
      playCount,
    });
    // 队列上限 200，防极端离线场景膨胀
    if (queue.playRecords.length > 200) queue.playRecords.splice(0, queue.playRecords.length - 200);
    writeQueue(this.storage, queue);
    if (this.online) this.setState("playRecords", "syncing");
    void this.flush("playRecords");
  }

  /* ---------- 拉取与推送 ---------- */

  /** 拉取服务端副本：合并回本地，再推送本地增量，实现多端收敛 */
  async pull(): Promise<void> {
    if (!this.online) return;
    this.setState("settings", "syncing");
    try {
      const { status, json } = await this.fetchJson("/api/sync");
      if (status === 401 || (json && json.code === "AUTH_REQUIRED")) {
        // 未登录：同步整体停用，保持本地即可
        this.setState("settings", "synced");
        return;
      }
      if (!json?.success || json.open) {
        this.setState("settings", "synced");
        return;
      }
      const serverSettings = (json.data?.settings ?? {}) as Record<string, unknown>;
      const serverBg = (json.data?.bgImages ?? []) as BgImageItem[];
      const cache = readServerCache(this.storage);
      writeServerCache(this.storage, { settings: serverSettings, bgImages: serverBg });

      const queue = readQueue(this.storage);
      const localPatch = queue.settingsPatch ?? {};
      const merged = mergeSettingsPatch(serverSettings, localPatch);
      this.applyLocalSettings(merged);
      queue.settingsPatch = localPatch;
      queue.bgImages = mergeBgImages(serverBg, queue.bgImages ?? []);
      writeQueue(this.storage, queue);

      await this.flush();
    } catch {
      this.setState("settings", "failed");
      this.scheduleRetry();
    }
  }

  /** 推送指定类别（或全部）待同步数据 */
  async flush(category?: SyncCategory): Promise<void> {
    if (!this.online) {
      for (const cat of category ? [category] : SYNC_CATEGORIES) {
        const queue = readQueue(this.storage);
        const hasWork =
          (cat === "settings" && !!queue.settingsPatch) ||
          (cat === "bgImages" && !!queue.bgImages) ||
          (cat === "playRecords" && queue.playRecords.length > 0);
        if (hasWork) this.setState(cat, "offline");
      }
      return;
    }
    const targets = category ? [category] : [...SYNC_CATEGORIES];
    for (const cat of targets) {
      const queue = readQueue(this.storage);
      if (cat === "settings" && queue.settingsPatch) {
        this.setState("settings", "syncing");
        try {
          const { json } = await this.fetchJson("/api/sync", {
            method: "POST",
            body: JSON.stringify({ action: "pushSettings", settings: queue.settingsPatch }),
          });
          if (json?.success) {
            writeServerCache(this.storage, {
              ...readServerCache(this.storage),
              settings: mergeSettingsPatch(readServerCache(this.storage).settings, queue.settingsPatch!),
            });
            queue.settingsPatch = null;
            writeQueue(this.storage, queue);
            this.setState("settings", "synced");
            this.retryAttempt = 0;
          } else {
            this.setState("settings", "failed");
          }
        } catch {
          this.setState("settings", "failed");
        }
      }
      if (cat === "bgImages" && queue.bgImages) {
        this.setState("bgImages", "syncing");
        try {
          const { json } = await this.fetchJson("/api/sync", {
            method: "POST",
            body: JSON.stringify({ action: "pushBgImages", images: queue.bgImages }),
          });
          if (json?.success) {
            const ids = (json.count ?? 0) > 0 ? queue.bgImages!.map((img, i) => ({ ...img, id: i + 1 })) : [];
            writeServerCache(this.storage, { ...readServerCache(this.storage), bgImages: ids });
            queue.bgImages = null;
            writeQueue(this.storage, queue);
            this.setState("bgImages", "synced");
          } else {
            this.setState("bgImages", "failed");
          }
        } catch {
          this.setState("bgImages", "failed");
        }
      }
      if (cat === "playRecords" && queue.playRecords.length > 0) {
        this.setState("playRecords", "syncing");
        try {
          const { json } = await this.fetchJson("/api/sync", {
            method: "POST",
            body: JSON.stringify({ action: "pushPlayRecords", records: queue.playRecords }),
          });
          if (json?.success) {
            queue.playRecords = [];
            writeQueue(this.storage, queue);
            this.setState("playRecords", "synced");
            this.retryAttempt = 0;
          } else {
            this.setState("playRecords", "failed");
          }
        } catch {
          this.setState("playRecords", "failed");
        }
      }
    }
    if (this.states.settings === "failed" || this.states.bgImages === "failed" || this.states.playRecords === "failed") {
      this.scheduleRetry();
    }
  }

  /** 手动重试 */
  retry(): void {
    this.retryAttempt = 0;
    this.clearTimerFn();
    void this.flush();
  }

  private scheduleRetry(): void {
    if (this.retryTimer) return;
    const delay = nextRetryDelayMs(this.retryAttempt++);
    this.retryTimer = this.setTimer(() => {
      this.retryTimer = null;
      if (this.online) void this.flush();
    }, delay);
  }

  private clearTimerFn(): void {
    if (this.retryTimer) {
      this.clearTimer(this.retryTimer);
      this.retryTimer = null;
    }
  }
}

/** 浏览器端单例：全应用共享一个同步状态机 */
let singleton: SyncManager | null = null;

/**
 * 服务端偏好落地回调注册。
 * 由 UI 层（SyncStatusBadge）注册为 settings.saveSettings，避免 sync.ts 反向
 * 依赖 settings.ts 形成循环导入；未注册时 pull 仅更新服务端缓存、不写本地。
 */
let settingsApplier: ((settings: Record<string, unknown>) => void) | null = null;
export function registerSettingsApplier(fn: (settings: Record<string, unknown>) => void): void {
  settingsApplier = fn;
}

export function getSyncManager(): SyncManager {
  if (!singleton) {
    singleton = new SyncManager({
      applyLocalSettings: (s) => settingsApplier?.(s),
    });
  }
  return singleton;
}
