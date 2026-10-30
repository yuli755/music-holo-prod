import type { RawPlatformTrack } from "@/types/music";

const keys = {
  favorites: "music-holo-app-favorites",
  history: "music-holo-app-history",
  queue: "music-holo-app-queue",
  playlists: "music-holo-app-playlists",
};

function read<T>(key: string, fallback: T): T {
  try { const value = JSON.parse(localStorage.getItem(key) || "null"); return value == null ? fallback : value as T; } catch { return fallback; }
}
function write<T>(key: string, value: T): void { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
function id(track: RawPlatformTrack): string { return `${track.platformId}:${track.id}`; }

export const appLocalStore = {
  favorites(): RawPlatformTrack[] { return read<RawPlatformTrack[]>(keys.favorites, []); },
  toggleFavorite(track: RawPlatformTrack): boolean {
    const current = this.favorites(); const key = id(track); const exists = current.some((item) => id(item) === key);
    write(keys.favorites, exists ? current.filter((item) => id(item) !== key) : [track, ...current]); return !exists;
  },
  history(): RawPlatformTrack[] { return read<RawPlatformTrack[]>(keys.history, []); },
  recordPlay(track: RawPlatformTrack): { merged: boolean; playCount: number } {
    const current = this.history(); const key = id(track); const found = current.find((item) => id(item) === key);
    if (found) { found.playCount = (found.playCount || 1) + 1; write(keys.history, [found, ...current.filter((item) => id(item) !== key)]); return { merged: true, playCount: found.playCount }; }
    write(keys.history, [{ ...track, playCount: 1 }, ...current].slice(0, 200)); return { merged: false, playCount: 1 };
  },
  clearHistory(): void { write(keys.history, []); },
  queue(): RawPlatformTrack[] { return read<RawPlatformTrack[]>(keys.queue, []); },
  setQueue(value: RawPlatformTrack[]): void { write(keys.queue, value); },
};
