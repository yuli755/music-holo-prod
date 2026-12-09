import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { passwordResetTokens, users } from "@/db/schema";
import { getSessionUser } from "@/lib/session";
import { ensureSchemaReady } from "@/lib/ensureSchema";
import {
  ADMIN_LINK_TYPE,
  RECOVERY_CODE_TYPE,
  createAdminResetToken,
} from "@/lib/accountRecoveryStore";

async function requireAdmin(request: Request) {
  const current = await getSessionUser(request);
  if (!current) {
    return {
      error: NextResponse.json(
        { success: false, error: "需要管理员登录" },
        { status: 401 },
      ),
    } as const;
  }
  if (!current.isAdmin) {
    return {
      error: NextResponse.json(
        { success: false, error: "需要管理员权限" },
        { status: 403 },
      ),
    } as const;
  }
  return { user: current } as const;
}

export async function GET(request: Request) {
  await ensureSchemaReady();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;

  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      isAdmin: users.isAdmin,
      createdAt: users.createdAt,
      securityQuestion: users.securityQuestion,
    })
    .from(users)
    .orderBy(users.id);
  const tokens = await db
    .select({
      userId: passwordResetTokens.userId,
      tokenType: passwordResetTokens.tokenType,
      usedAt: passwordResetTokens.usedAt,
      expiresAt: passwordResetTokens.expiresAt,
    })
    .from(passwordResetTokens);

  const now = Date.now();
  const data = rows.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    isAdmin: row.isAdmin,
    createdAt: row.createdAt,
    hasSecurityQuestion: !!row.securityQuestion,
    recoveryCodesRemaining: tokens.filter(
      (token) =>
        token.userId === row.id &&
        token.tokenType === RECOVERY_CODE_TYPE &&
        !token.usedAt,
    ).length,
    activeResetLinks: tokens.filter(
      (token) =>
        token.userId === row.id &&
        token.tokenType === ADMIN_LINK_TYPE &&
        !token.usedAt &&
        token.expiresAt &&
        token.expiresAt.getTime() > now,
    ).length,
  }));
  return NextResponse.json({ success: true, data });
}

export async function POST(request: Request) {
  await ensureSchemaReady();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) ?? {};
  } catch {
    return NextResponse.json({ success: false, error: "请求参数无效" }, { status: 400 });
  }
  if (String(body.action || "") !== "createResetLink") {
    return NextResponse.json({ success: false, error: "未知操作" }, { status: 400 });
  }
  const userId = Number(body.userId);
  if (!Number.isInteger(userId) || userId <= 0) {
    return NextResponse.json({ success: false, error: "缺少有效用户 ID" }, { status: 400 });
  }
  const [target] = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!target) {
    return NextResponse.json({ success: false, error: "目标用户不存在" }, { status: 404 });
  }

  const reset = await createAdminResetToken(userId);
  const origin = new URL(request.url).origin;
  const url = `${origin}/?passwordReset=${encodeURIComponent(reset.token)}`;
  return NextResponse.json({
    success: true,
    data: {
      userId: target.id,
      username: target.username,
      url,
      expiresAt: reset.expiresAt.toISOString(),
      expiresInMinutes: 15,
    },
  });
}
