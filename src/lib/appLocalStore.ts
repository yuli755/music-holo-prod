import type { RawPlatformTrack } from "@/types/music";

const keys = {
  favorites: "music-holo-app-favorites",
  history: "music-holo-app-history",
  queue: "music-holo-app-queue",
  playlists: "music-holo-app-playlists",
  sources: "music-holo-app-sources",
};

export interface LocalPlaylist {
  id: number;
  name: string;
  description: string | null;
  tracks: RawPlatformTrack[];
  createdAt: number;
}

export interface LocalStoreBackup {
  version: number;
  exportedAt: string;
  favorites: RawPlatformTrack[];
  history: RawPlatformTrack[];
  playlists: LocalPlaylist[];
}

function read<T>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return value == null ? fallback : (value as T);
  } catch {
    return fallback;
  }
}

/**
 * 安全持久化写入：
 * 当触发 QuotaExceededError（存储满配额）时，自动触发自愈：
 * 依次尝试修剪播放历史（由 200 降至 50，再降至 20），优先保证自建歌单与收藏的完整性。
 */
function safeWrite<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err: any) {
    // 捕获配额超限异常，尝试自动腾挪空间
    if (err?.name === "QuotaExceededError" || err?.name === "NS_ERROR_DOM_QUOTA_REACHED") {
      try {
        const hist = read<RawPlatformTrack[]>(keys.history, []);
        if (hist.length > 50) {
          localStorage.setItem(keys.history, JSON.stringify(hist.slice(0, 50)));
          localStorage.setItem(key, JSON.stringify(value));
          return true;
        } else if (hist.length > 0 && key !== keys.history) {
          // 清空历史以保住收藏或歌单
          localStorage.removeItem(keys.history);
          localStorage.setItem(key, JSON.stringify(value));
          return true;
        }
      } catch {
        /* 自愈仍失败 */
      }
    }
    console.error(`[appLocalStore] 写入 ${key} 失败:`, err);
    return false;
  }
}

function id(track: RawPlatformTrack): string {
  return `${track.platformId}:${track.id}`;
}

export const appLocalStore = {
  favorites(): RawPlatformTrack[] {
    return read<RawPlatformTrack[]>(keys.favorites, []);
  },

  toggleFavorite(track: RawPlatformTrack): boolean {
    const current = this.favorites();
    const key = id(track);
    const exists = current.some((item) => id(item) === key);
    safeWrite(keys.favorites, exists ? current.filter((item) => id(item) !== key) : [track, ...current]);
    return !exists;
  },

  history(): RawPlatformTrack[] {
    return read<RawPlatformTrack[]>(keys.history, []);
  },

  recordPlay(track: RawPlatformTrack): { merged: boolean; playCount: number } {
    const current = this.history();
    const key = id(track);
    const found = current.find((item) => id(item) === key);
    if (found) {
      found.playCount = (found.playCount || 1) + 1;
      safeWrite(keys.history, [found, ...current.filter((item) => id(item) !== key)]);
      return { merged: true, playCount: found.playCount };
    }
    safeWrite(keys.history, [{ ...track, playCount: 1 }, ...current].slice(0, 200));
    return { merged: false, playCount: 1 };
  },

  clearHistory(): void {
    try {
      localStorage.removeItem(keys.history);
    } catch {}
  },

  queue(): RawPlatformTrack[] {
    return read<RawPlatformTrack[]>(keys.queue, []);
  },

  setQueue(value: RawPlatformTrack[]): void {
    safeWrite(keys.queue, value);
  },

  playlists(): LocalPlaylist[] {
    return read<LocalPlaylist[]>(keys.playlists, []);
  },

  createPlaylist(name: string, description = "Music Holo 歌单"): LocalPlaylist {
    const list = this.playlists();
    const item = { id: Date.now(), name, description, tracks: [], createdAt: Date.now() };
    safeWrite(keys.playlists, [item, ...list]);
    return item;
  },

  deletePlaylist(idValue: number): void {
    safeWrite(
      keys.playlists,
      this.playlists().filter((item) => item.id !== idValue)
    );
  },

  addToPlaylist(idValue: number, track: RawPlatformTrack): boolean {
    const list = this.playlists();
    const item = list.find((playlist) => playlist.id === idValue);
    if (!item) return false;
    if (item.tracks.some((entry) => id(entry) === id(track))) return false;
    item.tracks.push(track);
    safeWrite(keys.playlists, list);
    return true;
  },

  playlist(idValue: number): LocalPlaylist | null {
    return this.playlists().find((item) => item.id === idValue) || null;
  },

  removeFromPlaylist(idValue: number, trackId: string): void {
    const list = this.playlists();
    const item = list.find((playlist) => playlist.id === idValue);
    if (!item) return;
    item.tracks = item.tracks.filter((track) => track.id !== trackId);
    safeWrite(keys.playlists, list);
  },

  /** 导出全部个人数据为标准 JSON 结构（供备份或迁移） */
  exportBackup(): LocalStoreBackup {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      favorites: this.favorites(),
      history: this.history(),
      playlists: this.playlists(),
    };
  },

  /** 从 JSON 备份恢复数据（支持增量合并或覆盖模式） */
  importBackup(backup: Partial<LocalStoreBackup>, mode: "merge" | "overwrite" = "merge"): {
    success: boolean;
    favoritesCount: number;
    playlistsCount: number;
  } {
    try {
      if (!backup || typeof backup !== "object") throw new Error("备份数据无效");

      // 逐条过滤掉缺 id/platformId 的脏数据：备份文件可能被手工编辑过，
      // 而 id() 对这类条目会拼出 "undefined:undefined"，让不同歌互相覆盖。
      const validTrack = (t: unknown): t is RawPlatformTrack =>
        !!t && typeof t === "object" && !!(t as RawPlatformTrack).id && !!(t as RawPlatformTrack).platformId;

      let newFavs = Array.isArray(backup.favorites) ? backup.favorites.filter(validTrack) : [];
      let newPlaylists = Array.isArray(backup.playlists)
        ? backup.playlists
            .filter((p): p is LocalPlaylist => !!p && typeof p === "object")
            .map((p) => ({
              ...p,
              name: String(p.name ?? "未命名歌单"),
              tracks: Array.isArray(p.tracks) ? p.tracks.filter(validTrack) : [],
            }))
        : [];

      if (mode === "merge") {
        const currentFavs = this.favorites();
        const favMap = new Map<string, RawPlatformTrack>();
        currentFavs.forEach((t) => favMap.set(id(t), t));
        newFavs.forEach((t) => favMap.set(id(t), t));
        newFavs = Array.from(favMap.values());

        // 歌单 id 撞车时重新发号。必须是整数：id 在其他地方按整数比较与存取，
        // 用 Date.now() + Math.random() 会造出带小数的脏 id，之后永远匹配不上。
        const currentPlaylists = this.playlists();
        const usedIds = new Set(currentPlaylists.map((p) => p.id));
        let nextId = Date.now();
        const reissue = (): number => {
          while (usedIds.has(nextId)) nextId++;
          usedIds.add(nextId);
          return nextId;
        };
        newPlaylists = [
          ...currentPlaylists,
          ...newPlaylists.map((p) => {
            const incoming = Number(p.id);
            if (!Number.isInteger(incoming) || usedIds.has(incoming)) {
              return { ...p, id: reissue() };
            }
            usedIds.add(incoming);
            return { ...p, id: incoming };
          }),
        ];
      }

      safeWrite(keys.favorites, newFavs);
      safeWrite(keys.playlists, newPlaylists);

      return {
        success: true,
        favoritesCount: newFavs.length,
        playlistsCount: newPlaylists.length,
      };
    } catch (e) {
      console.error("[appLocalStore] 恢复备份失败:", e);
      return { success: false, favoritesCount: 0, playlistsCount: 0 };
    }
  },
};
