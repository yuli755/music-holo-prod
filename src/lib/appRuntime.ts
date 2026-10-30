import { Capacitor } from "@capacitor/core";

export const isAppRuntime = Capacitor.isNativePlatform();

const AUTH_KEY = "music-holo-app-auth";
export interface LocalAuth { authenticated: boolean; user: { id: number; username: string; displayName: string; isAdmin: boolean } | null; }

export function readLocalAuth(): LocalAuth {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) || "null") || { authenticated: false, user: null }; } catch { return { authenticated: false, user: null }; }
}
export function writeLocalAuth(value: LocalAuth): void { try { localStorage.setItem(AUTH_KEY, JSON.stringify(value)); } catch {} }
export function clearLocalAuth(): void { try { localStorage.removeItem(AUTH_KEY); } catch {} }
export function appImageUrl(url: string): string {
  if (!url) return "";
  return isAppRuntime ? url : `/api/img?u=${encodeURIComponent(url)}`;
}
