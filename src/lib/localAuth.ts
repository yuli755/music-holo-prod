import { appLocalStore } from "./appLocalStore";

const AUTH_KEY = "music-holo-app-auth";
const AVATAR_KEY = "music-holo-app-avatar";

export interface LocalAuth {
  authenticated: boolean;
  user: { id: number; username: string; displayName: string; isAdmin: boolean } | null;
  passwordHash?: string;
}

// 保留既有本机凭据的校验方式。它只是本机账号，不能用作服务器会话或管理权限。
export function localPasswordHash(password: string): string {
  let hash = 2166136261;
  for (let i = 0; i < password.length; i++) hash = Math.imul(hash ^ password.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16);
}

export function readLocalAuth(): LocalAuth {
  try {
    const value = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
    return value?.user?.username ? value : { authenticated: false, user: null };
  } catch {
    return { authenticated: false, user: null };
  }
}

export function writeLocalAuth(value: LocalAuth): void {
  localStorage.setItem(AUTH_KEY, JSON.stringify(value));
}

/** 删除凭据只用于注销；普通退出必须保留账号，以便下次验证密码。 */
export function clearLocalAuth(): void {
  localStorage.removeItem(AUTH_KEY);
}

export function readLocalAvatar(): string {
  try { return localStorage.getItem(AVATAR_KEY) || ""; } catch { return ""; }
}

export function writeLocalAvatar(value: string): void {
  localStorage.setItem(AVATAR_KEY, value);
}

const failure = (error: string, status: number) => Response.json({ success: false, error }, { status });

export function localAuthRequest(body?: Record<string, unknown>): Response {
  try {
    const existing = readLocalAuth();
    if (!body) return Response.json({ success: true, data: existing.authenticated ? existing.user : null });
    const action = String(body.action || "");
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    if (action === "logout") {
      writeLocalAuth({ ...existing, authenticated: false });
      return Response.json({ success: true });
    }
    if (action === "register") {
      if (!/^[\w\u4e00-\u9fa5-]{2,24}$/.test(username)) return failure("用户名需为 2-24 位字母/数字/中文/连字符", 400);
      if (password.length < 6) return failure("密码至少 6 位", 400);
      if (existing.user) return failure("本机已有账号，请直接登录或先注销", 409);
      const user = { id: 0, username, displayName: String(body.displayName || username).trim().slice(0, 24) || username, isAdmin: false };
      writeLocalAuth({ authenticated: true, user, passwordHash: localPasswordHash(password) });
      return Response.json({ success: true, data: user });
    }
    if (action === "login") {
      if (!existing.user) return failure("本机尚未注册账号，请先切换到注册", 401);
      if (existing.user.username !== username || !password ||
          (existing.passwordHash && existing.passwordHash !== localPasswordHash(password))) {
        return failure("用户名或密码不正确", 401);
      }
      writeLocalAuth({ ...existing, authenticated: true, passwordHash: localPasswordHash(password) });
      return Response.json({ success: true, data: existing.user });
    }
    if (!existing.authenticated || !existing.user) return failure("需要登录后使用", 401);
    if (action === "changePassword") {
      const oldPassword = String(body.oldPassword || "");
      const newPassword = String(body.newPassword || "");
      if (newPassword.length < 6) return failure("新密码至少需要 6 位", 400);
      if (!existing.passwordHash || existing.passwordHash !== localPasswordHash(oldPassword)) return failure("旧密码不正确", 400);
      writeLocalAuth({ ...existing, passwordHash: localPasswordHash(newPassword) });
      return Response.json({ success: true });
    }
    if (action === "deleteAccount") {
      if (!existing.passwordHash || existing.passwordHash !== localPasswordHash(password)) return failure("密码确认不正确，注销未执行", 400);
      appLocalStore.clearPersonalData();
      localStorage.removeItem(AVATAR_KEY);
      for (const key of ["music-holo-session-v1", "music-holo-playback-heartbeat-v1"]) localStorage.removeItem(key);
      const settings = JSON.parse(localStorage.getItem("music-holo-settings-v1") || "{}");
      delete settings.nickname;
      localStorage.setItem("music-holo-settings-v1", JSON.stringify(settings));
      clearLocalAuth();
      return Response.json({ success: true });
    }
    if (action === "updateAvatar") {
      const avatar = String(body.avatar || "");
      if (avatar.length > 80 * 1024) return failure("头像数据过大，请重新压缩", 400);
      writeLocalAvatar(avatar);
      return Response.json({ success: true, avatar: avatar || null });
    }
    return failure("未知操作", 400);
  } catch {
    return failure("本机数据保存失败，请检查存储空间后重试", 500);
  }
}
