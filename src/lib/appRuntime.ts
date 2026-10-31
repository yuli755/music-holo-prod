import { Capacitor } from "@capacitor/core";

export const isAppRuntime = Capacitor.isNativePlatform();

const AUTH_KEY = "music-holo-app-auth";
export interface LocalAuth { authenticated: boolean; user: { id: number; username: string; displayName: string; isAdmin: boolean } | null; passwordHash?: string; }
export function localPasswordHash(password: string): string { let hash = 2166136261; for (let i = 0; i < password.length; i++) hash = Math.imul(hash ^ password.charCodeAt(i), 16777619); return (hash >>> 0).toString(16); }

export function readLocalAuth(): LocalAuth {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) || "null") || { authenticated: false, user: null }; } catch { return { authenticated: false, user: null }; }
}
export function writeLocalAuth(value: LocalAuth): void { try { localStorage.setItem(AUTH_KEY, JSON.stringify(value)); } catch {} }
export function clearLocalAuth(): void { try { localStorage.removeItem(AUTH_KEY); } catch {} }
const AVATAR_KEY = "music-holo-app-avatar";
export function readLocalAvatar(): string { try { return localStorage.getItem(AVATAR_KEY) || ""; } catch { return ""; } }
export function writeLocalAvatar(value: string): void { try { localStorage.setItem(AVATAR_KEY, value); } catch {} }
export function appImageUrl(url: string): string {
  if (!url) return "";
  return isAppRuntime ? url : `/api/img?u=${encodeURIComponent(url)}`;
}

/** Compatibility fetch for the few original page callbacks that still use API-shaped responses. */
export async function appFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (!isAppRuntime || !url.startsWith("/api/")) return fetch(input, init);
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  if (url === "/api/auth" && (!init?.method || init.method === "GET")) return Response.json({ success: true, data: readLocalAuth().user });
  if (url === "/api/auth" && body?.action === "logout") { clearLocalAuth(); return Response.json({ success: true }); }
  if (url === "/api/music/playlist-import") {
    const { playlistImportService } = await import("@/lib/services");
    const result = await playlistImportService.import(body?.playlistId ?? body?.id ?? "");
    return Response.json(result.ok ? { success: true, data: result.data } : { success: false, error: result.error?.detail }, { status: result.ok ? 200 : 500 });
  }
  if (url.startsWith("/api/music/playlists")) {
    const { catalogService } = await import("@/lib/services");
    const result = await catalogService.playlistDetail(new URL(url, "https://app.local").searchParams.get("id") || "");
    return Response.json(result.ok ? { success: true, data: result.data } : { success: false, error: result.error?.detail }, { status: result.ok ? 200 : 500 });
  }
  if (url.startsWith("/api/sources")) {
    const { sourceService } = await import("@/lib/services");
    if (url.includes("/import")) return Response.json({ success: false, error: "请使用 App 内部导入流程" }, { status: 501 });
    const parsed = body || {};
    if ((init?.method || "GET").toUpperCase() === "GET") { const result = await sourceService.list(); return Response.json(result.ok ? { success: true, data: result.data } : { success: false, error: result.error?.detail }, { status: result.ok ? 200 : 500 }); }
    if ((init?.method || "GET").toUpperCase() === "POST") { const result = await sourceService.importScript(parsed.code || "", parsed.name || "自定义音源", parsed.description || ""); return Response.json(result.ok ? { success: true, data: result.data } : { success: false, error: result.error?.detail }, { status: result.ok ? 200 : 500 }); }
    if ((init?.method || "GET").toUpperCase() === "PUT") { const result = parsed.enabled ? await sourceService.enable(Number(parsed.id)) : await sourceService.update(Number(parsed.id), parsed.code || "", parsed.name || "", parsed.description || ""); return Response.json(result.ok ? { success: true, data: result.data } : { success: false, error: result.error?.detail }, { status: result.ok ? 200 : 500 }); }
    if ((init?.method || "GET").toUpperCase() === "DELETE") { const result = await sourceService.remove(Number(new URL(url, "https://app.local").searchParams.get("id"))); return Response.json(result.ok ? { success: true } : { success: false, error: result.error?.detail }, { status: result.ok ? 200 : 500 }); }
  }
  return Response.json({ success: false, error: "该功能已迁移到 App 内部服务" }, { status: 501 });
}
