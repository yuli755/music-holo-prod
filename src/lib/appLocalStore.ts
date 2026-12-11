import type { RawPlatformTrack } from "@/types/music";

const keys = {
  favorites: "music-holo-app-favorites",
  history: "music-holo-app-history",
  queue: "music-holo-app-queue",
  playlists: "music-holo-app-playlists",
  favoritePlaylists: "music-holo-app-favorite-playlists",
};

export interface LocalPlaylist {
  id: number;
  name: string;
  description: string | null;
  tracks: RawPlatformTrack[];
  createdAt: number;
}
export interface LocalHistoryTrack extends RawPlatformTrack { playedAt?: number; }
export interface LocalFavoritePlaylist {
  id: number;
  platform: string;
  sourceId: string;
  name: string;
  cover: string | null;
  description: string | null;
  updateFreq: string | null;
  createdAt: string;
}
export interface LocalStoreBackup {
  version: number;
  exportedAt: string;
  favorites: RawPlatformTrack[];
  history: LocalHistoryTrack[];
  playlists: LocalPlaylist[];
  favoritePlaylists?: LocalFavoritePlaylist[];
}

function read<T>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return value == null ? fallback : (value as T);
  } catch { return fallback; }
}
const validTrack = (value: unknown): value is RawPlatformTrack =>
  !!value && typeof value === "object" && !!(value as RawPlatformTrack).id && !!(value as RawPlatformTrack).platformId;
function tracks<T extends RawPlatformTrack>(value: unknown): T[] {
  return Array.isArray(value) ? value.filter(validTrack) as T[] : [];
}
const id = (track: RawPlatformTrack) => `${track.platformId}:${track.id}`;

/** 多集合恢复先保存旧值；任一步失败就回滚已经写入的集合，绝不报告部分成功。 */
function writeBatch(values: Record<string, unknown>): void {
  const previous = new Map(Object.keys(values).map(key => [key, localStorage.getItem(key)]));
  const changed: string[] = [];
  try {
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(key, JSON.stringify(value));
      changed.push(key);
    }
  } catch (error) {
    // 只回滚确实改变过的键；新写入的大集合先移除，为原有数据释放配额。
    const modified = changed.filter(key => localStorage.getItem(key) !== previous.get(key));
    for (const key of modified) localStorage.removeItem(key);
    for (const key of modified) {
      const original = previous.get(key);
      if (original != null) localStorage.setItem(key, original);
    }
    throw error;
  }
}

/** 配额不足时逐步裁剪历史，优先保住歌单/收藏；最终失败必须向业务层抛错。 */
function write(key: string, value: unknown): void {
  const encoded = JSON.stringify(value);
  try { localStorage.setItem(key, encoded); return; }
  catch (error: unknown) {
    const name = (error as { name?: string })?.name;
    if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED") {
      const history = tracks<LocalHistoryTrack>(read(keys.history, []));
      // 历史本身写入时裁剪待写值；不能裁完旧历史又写回完整数组。
      const candidates = key === keys.history ? tracks<LocalHistoryTrack>(value) : history;
      for (const limit of [50, 20, 0]) {
        if (candidates.length <= limit) continue;
        try {
          if (key === keys.history) localStorage.setItem(key, JSON.stringify(candidates.slice(0, limit)));
          else writeBatch({ [keys.history]: history.slice(0, limit), [key]: value });
          return;
        } catch { /* 再尝试更小的历史集合 */ }
      }
    }
    throw new Error("本机存储空间不足或不可用，数据未保存，请先导出备份并释放空间");
  }
}

function nextId(existing: Array<{ id: number }>): number {
  let value = Date.now();
  const used = new Set(existing.map(item => item.id));
  while (used.has(value)) value++;
  return value;
}
function normalizePlaylists(value: unknown): LocalPlaylist[] {
  if (!Array.isArray(value)) return [];
  const result: LocalPlaylist[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const incoming = Number(item.id);
    result.push({
      id: Number.isInteger(incoming) && incoming > 0 && !result.some(p => p.id === incoming) ? incoming : nextId(result),
      name: String(item.name ?? "未命名歌单"),
      description: item.description == null ? null : String(item.description),
      tracks: tracks(item.tracks),
      createdAt: Number(item.createdAt) || Date.now(),
    });
  }
  return result;
}
function normalizeFavoritePlaylists(value: unknown): LocalFavoritePlaylist[] {
  return Array.isArray(value) ? value.filter(item => item && item.sourceId && item.platform && item.name) : [];
}

export const appLocalStore = {
  favorites(): RawPlatformTrack[] { return tracks(read(keys.favorites, [])); },
  toggleFavorite(track: RawPlatformTrack): boolean {
    const current = this.favorites();
    const exists = current.some(item => id(item) === id(track));
    write(keys.favorites, exists ? current.filter(item => id(item) !== id(track)) : [track, ...current]);
    return !exists;
  },
  history(): LocalHistoryTrack[] { return tracks(read(keys.history, [])); },
  recordPlay(track: RawPlatformTrack): { merged: boolean; playCount: number } {
    const current = this.history();
    const now = Date.now();
    const found = current.find(item => id(item) === id(track) && (!item.playedAt || now - item.playedAt < 30 * 60_000));
    const playCount = (found?.playCount || (found ? 1 : 0)) + 1;
    const entry = { ...track, playCount, playedAt: now };
    write(keys.history, [entry, ...current.filter(item => item !== found)].slice(0, 200));
    return { merged: !!found, playCount };
  },
  clearHistory(): void { localStorage.removeItem(keys.history); },
  /** 删除指定历史记录（多选批量删除用）：按平台原生 ID 匹配 */
  removeHistory(items: Array<{ platformId: string; id: string }>): number {
    if (!items.length) return 0;
    const set = new Set(items.map(i => `${i.platformId}::${i.id}`));
    const current = this.history();
    const next = current.filter(item => !set.has(`${item.platformId}::${item.id}`));
    if (next.length === current.length) return 0;
    write(keys.history, next);
    return current.length - next.length;
  },
  queue(): RawPlatformTrack[] { return tracks(read(keys.queue, [])); },
  setQueue(value: RawPlatformTrack[]): void { write(keys.queue, value); },
  playlists(): LocalPlaylist[] { return normalizePlaylists(read(keys.playlists, [])); },
  createPlaylist(name: string, description = "Music Holo 歌单", initialTracks: RawPlatformTrack[] = []): LocalPlaylist {
    const list = this.playlists();
    const item = { id: nextId(list), name, description, tracks: initialTracks, createdAt: Date.now() };
    write(keys.playlists, [item, ...list]);
    return item;
  },
  deletePlaylist(idValue: number): void { write(keys.playlists, this.playlists().filter(item => item.id !== idValue)); },
  addToPlaylist(idValue: number, track: RawPlatformTrack): boolean {
    const list = this.playlists();
    const item = list.find(playlist => playlist.id === idValue);
    if (!item) return false;
    if (item.tracks.some(entry => id(entry) === id(track))) return false;
    item.tracks.push(track);
    write(keys.playlists, list);
    return true;
  },
  playlist(idValue: number): LocalPlaylist | null { return this.playlists().find(item => item.id === idValue) || null; },
  removeFromPlaylist(idValue: number, trackId: string, platform?: string): void {
    const list = this.playlists();
    const item = list.find(playlist => playlist.id === idValue);
    if (!item) throw new Error("歌单不存在");
    item.tracks = item.tracks.filter(track => String(track.id) !== trackId || (platform && track.platformId !== platform));
    write(keys.playlists, list);
  },
  favoritePlaylists(): LocalFavoritePlaylist[] { return normalizeFavoritePlaylists(read(keys.favoritePlaylists, [])); },
  toggleFavoritePlaylist(chart: Pick<LocalFavoritePlaylist, "platform" | "sourceId" | "name"> & Partial<LocalFavoritePlaylist>): boolean {
    const list = this.favoritePlaylists();
    const same = (item: LocalFavoritePlaylist) => item.platform === chart.platform && item.sourceId === chart.sourceId;
    const exists = list.some(same);
    const item: LocalFavoritePlaylist = {
      ...chart, id: nextId(list), cover: chart.cover ?? null, description: chart.description ?? null,
      updateFreq: chart.updateFreq ?? null, createdAt: new Date().toISOString(),
    };
    write(keys.favoritePlaylists, exists ? list.filter(item => !same(item)) : [item, ...list]);
    return !exists;
  },
  clearPersonalData(): void { for (const key of Object.values(keys)) localStorage.removeItem(key); },
  exportBackup(): LocalStoreBackup {
    return { version: 1, exportedAt: new Date().toISOString(), favorites: this.favorites(), history: this.history(), playlists: this.playlists(), favoritePlaylists: this.favoritePlaylists() };
  },
  importBackup(backup: Partial<LocalStoreBackup>, mode: "merge" | "overwrite" = "merge"): {
    success: boolean; favoritesCount: number; playlistsCount: number;
  } {
    try {
      if (!backup || typeof backup !== "object" || Array.isArray(backup) || backup.version !== 1) throw new Error("备份数据无效");
      let favorites = tracks(backup.favorites);
      let history = tracks<LocalHistoryTrack>(backup.history);
      let playlists = normalizePlaylists(backup.playlists);
      let favoritePlaylists = normalizeFavoritePlaylists(backup.favoritePlaylists);
      if (mode === "merge") {
        favorites = [...new Map([...this.favorites(), ...favorites].map(item => [id(item), item])).values()];
        // 同一事件的备份重复恢复只取最大计数，不能把每次导入都算成一次播放。
        const events = new Map<string, LocalHistoryTrack>();
        for (const item of [...this.history(), ...history]) {
          const key = `${id(item)}:${item.playedAt ?? "legacy"}`;
          const existing = events.get(key);
          if (!existing || (item.playCount || 1) > (existing.playCount || 1)) events.set(key, item);
        }
        history = [...events.values()];
        const current = this.playlists();
        for (const item of playlists) {
          if (current.some(p => p.id === item.id)) item.id = nextId(current);
          current.push(item);
        }
        playlists = current;
        favoritePlaylists = [...new Map([...this.favoritePlaylists(), ...favoritePlaylists].map(item => [`${item.platform}:${item.sourceId}`, item])).values()];
      }
      history.sort((a, b) => (b.playedAt || 0) - (a.playedAt || 0));
      writeBatch({ [keys.favorites]: favorites, [keys.playlists]: playlists, [keys.history]: history.slice(0, 200), [keys.favoritePlaylists]: favoritePlaylists });
      return { success: true, favoritesCount: favorites.length, playlistsCount: playlists.length };
    } catch {
      return { success: false, favoritesCount: 0, playlistsCount: 0 };
    }
  },
};
