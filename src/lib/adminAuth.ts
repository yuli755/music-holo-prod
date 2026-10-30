import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";

/**
 * 音源管理/脚本执行类写接口的极简管理鉴权。
 * ------------------------------------------------------------------
 * 背景：LX 音源脚本会在服务端 node:vm 中执行（vm 不是安全边界），
 * 任何能写入/注入脚本的人 = 任何能在服务器上执行代码的人。
 *
 * 策略（满足其一即放行）：
 * 1. 管理员会话：已登录且 isAdmin=true（账号系统启用后的主通道）
 * 2. ADMIN_TOKEN：请求携带 x-admin-token 或 Authorization: Bearer <token>，完全匹配
 * 3. 本地模式：未配置 ADMIN_TOKEN 且系统无注册用户（单机开箱即用）
 *    ⚠️ 公网部署时必须配置 ADMIN_TOKEN 或创建管理员账号，否则管理接口对全网开放。
 */
export async function checkAdmin(request: Request): Promise<NextResponse | null> {
  // 1) 管理员会话优先
  const user = await getSessionUser(request).catch(() => null);
  if (user?.isAdmin) return null;

  // 2) 显式令牌
  const expected = process.env.ADMIN_TOKEN?.trim();
  if (expected) {
    const header = request.headers.get("x-admin-token")?.trim() ?? "";
    const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if ((header && header === expected) || (bearer && bearer === expected)) return null;
    return NextResponse.json(
      {
        success: false,
        error: "需要管理员权限：请以管理员账号登录，或在请求头携带 x-admin-token",
      },
      { status: 401 }
    );
  }

  // 3) 本地模式：无账号系统时放行；一旦有人注册，写接口立即收口到管理员
  const { hasAnyUser } = await import("@/lib/session");
  if (await hasAnyUser().catch(() => true)) {
    return NextResponse.json(
      { success: false, error: "需要管理员权限：请先登录管理员账号" },
      { status: 401 }
    );
  }
  return null;
}
