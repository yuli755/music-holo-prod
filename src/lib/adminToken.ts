/**
 * 管理员令牌（客户端侧）
 * ------------------------------------------------------------------
 * 公网部署且服务端配置了 ADMIN_TOKEN 时，音源管理写接口需要携带
 * x-admin-token。令牌由管理员在音源中枢 UI 中输入一次，存 localStorage。
 * 本地开发模式（服务端未配置 ADMIN_TOKEN）不需要任何操作。
 */
const KEY = "music-holo-admin-token";

export function getAdminToken(): string {
  try {
    return window.localStorage.getItem(KEY)?.trim() || "";
  } catch {
    return "";
  }
}

export function setAdminToken(token: string): void {
  try {
    const t = token.trim();
    if (t) window.localStorage.setItem(KEY, t);
    else window.localStorage.removeItem(KEY);
  } catch {
    /* storage 不可用时静默 */
  }
}

/** 需要携带令牌的请求头（未配置时为空对象） */
export function adminHeaders(): Record<string, string> {
  const t = getAdminToken();
  return t ? { "x-admin-token": t } : {};
}

/**
 * 识别服务端 401 管理员鉴权错误，用于触发令牌输入 UI。
 *
 * ⚠️ 匹配口径必须覆盖服务端 adminAuth.ts 的**实际**文案：
 *   「需要管理员权限：请以管理员账号登录，或在请求头携带 x-admin-token」
 * 早期只匹配「管理员令牌」四个字，导致 guard 认不出 401，
 * 令牌输入框永不弹出 —— 用户只看到一句技术报错，表现为「音源无法增删改」。
 */
export function isAdminAuthError(message: string | undefined | null): boolean {
  if (!message) return false;
  return /管理员(令牌|权限)|x-admin-token|HTTP\s*401|\b401\b/.test(message);
}
