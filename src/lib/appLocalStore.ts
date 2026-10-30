import type { RawPlatformTrack } from "@/types/music";

const keys = {
  favorites: "music-holo-app-favorites",
  history: "music-holo-app-history",
  queue: "music-holo-app-queue",
  playlists: "music-holo-app-playlists",
};
export interface LocalPlaylist { id: number; name: string; description: string | null; tracks: RawPlatformTrack[]; createdAt: number; }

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
  playlists(): LocalPlaylist[] { return read<LocalPlaylist[]>(keys.playlists, []); },
  createPlaylist(name: string, description = "Music Holo 歌单"): LocalPlaylist { const list = this.playlists(); const item = { id: Date.now(), name, description, tracks: [], createdAt: Date.now() }; write(keys.playlists, [item, ...list]); return item; },
  deletePlaylist(idValue: number): void { write(keys.playlists, this.playlists().filter((item) => item.id !== idValue)); },
  addToPlaylist(idValue: number, track: RawPlatformTrack): boolean { const list = this.playlists(); const item = list.find((playlist) => playlist.id === idValue); if (!item) return false; if (item.tracks.some((entry) => id(entry) === id(track))) return false; item.tracks.push(track); write(keys.playlists, list); return true; },
  playlist(idValue: number): LocalPlaylist | null { return this.playlists().find((item) => item.id === idValue) || null; },
  removeFromPlaylist(idValue: number, trackId: string): void { const list = this.playlists(); const item = list.find((playlist) => playlist.id === idValue); if (!item) return; item.tracks = item.tracks.filter((track) => track.id !== trackId); write(keys.playlists, list); },
};
