import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSessionUser, SESSION_COOKIE, type SessionUser } from "./session";

/**
 * 管理控制台鉴权
 * ------------------------------------------------------------------
 * - requireAdmin：供 Route Handler 使用，非管理员返回 401/403 的 NextResponse；
 * - getAdminSessionUser：供 /admin 服务端布局使用，从 Cookie 解析管理员会话。
 */

export async function requireAdmin(
  request: Request,
): Promise<SessionUser | NextResponse> {
  const user = await getSessionUser(request);
  if (!user) {
    return NextResponse.json(
      { success: false, error: "需要管理员登录" },
      { status: 401 },
    );
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { success: false, error: "需要管理员权限" },
      { status: 403 },
    );
  }
  return user;
}

export function isDenied(
  result: SessionUser | NextResponse,
): result is NextResponse {
  return result instanceof NextResponse;
}

/** 服务端组件用：从请求 Cookie 解析管理员会话（非管理员返回 null）。 */
export async function getAdminSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const request = new Request("http://internal/", {
    headers: { cookie: `${SESSION_COOKIE}=${token}` },
  });
  const user = await getSessionUser(request);
  return user?.isAdmin ? user : null;
}
