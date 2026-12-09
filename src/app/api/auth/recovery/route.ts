import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { clientKeyOf, rateLimit } from "@/lib/rateLimit";
import {
  clearSessionCookieHeader,
  getSessionUser,
  verifyPassword,
} from "@/lib/session";
import { ensureSchemaReady } from "@/lib/ensureSchema";
import {
  hashRecoverySecret,
  normalizeSecurityAnswer,
  validateNewPassword,
} from "@/lib/accountRecovery";
import {
  clearSecurityQuestion,
  getRecoveryStatus,
  replaceRecoveryCodes,
  resetPasswordWithAdminToken,
  resetPasswordWithRecoveryCode,
  resetPasswordWithSecurityAnswer,
  setSecurityQuestion,
} from "@/lib/accountRecoveryStore";

/** 公开找回失败统一文案，避免通过响应差异枚举账号。 */
const GENERIC_RECOVERY_ERROR = "找回信息无效或已过期，请检查后重试";
const RECOVERY_ATTEMPT_LIMIT = 5;
const RECOVERY_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;

function recoveryFailure(message = GENERIC_RECOVERY_ERROR, status = 400) {
  return NextResponse.json({ success: false, error: message }, { status });
}

export async function GET(request: Request) {
  await ensureSchemaReady();
  const current = await getSessionUser(request);
  if (!current) return recoveryFailure("需要登录后查看账号安全设置", 401);
  const status = await getRecoveryStatus(current.id);
  return NextResponse.json({ success: true, data: status });
}

export async function POST(request: Request) {
  await ensureSchemaReady();
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) ?? {};
  } catch {
    return recoveryFailure("请求参数无效");
  }
  const action = String(body.action || "");

  try {
    /* ---------------- 已登录的账号安全设置 ---------------- */
    if (
      action === "regenerateRecoveryCodes" ||
      action === "setSecurityQuestion" ||
      action === "clearSecurityQuestion"
    ) {
      const current = await getSessionUser(request);
      if (!current) return recoveryFailure("需要登录后操作", 401);
      const currentPassword = String(body.currentPassword || "");
      const [row] = await db
        .select({ passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, current.id))
        .limit(1);
      if (!row || !verifyPassword(currentPassword, row.passwordHash)) {
        return recoveryFailure("当前密码不正确", 400);
      }

      if (action === "regenerateRecoveryCodes") {
        const recoveryCodes = await replaceRecoveryCodes(current.id);
        return NextResponse.json({
          success: true,
          data: { recoveryCodes },
          message: "新的恢复码已生成，旧恢复码已全部失效",
        });
      }

      if (action === "setSecurityQuestion") {
        const question = String(body.question || "").trim();
        const answer = String(body.answer || "");
        if (question.length < 4 || question.length > 120) {
          return recoveryFailure("密保问题长度需为 4-120 个字符", 400);
        }
        if (normalizeSecurityAnswer(answer).length < 2) {
          return recoveryFailure("密保答案至少需要 2 个字符", 400);
        }
        await setSecurityQuestion(current.id, question, answer);
        return NextResponse.json({ success: true, message: "密保问题已保存" });
      }

      await clearSecurityQuestion(current.id);
      return NextResponse.json({ success: true, message: "密保问题已清除" });
    }

    /* ---------------- 公开密码重置 ---------------- */
    const newPassword = String(body.newPassword || "");
    const passwordError = validateNewPassword(newPassword);
    if (passwordError) return recoveryFailure(passwordError, 400);

    const username = String(body.username || "").trim();
    const token = String(body.token || "").trim();
    const rateIdentity = token || username;
    const rateKey = `recovery:${clientKeyOf(request)}:${hashRecoverySecret(rateIdentity).slice(0, 16)}`;
    const limited = rateLimit(
      rateKey,
      RECOVERY_ATTEMPT_LIMIT,
      RECOVERY_ATTEMPT_WINDOW_MS,
    );
    if (!limited.ok) {
      return NextResponse.json(
        { success: false, error: "找回尝试过于频繁，请稍后再试" },
        { status: 429, headers: { "Retry-After": String(limited.retryAfter) } },
      );
    }

    let reset = false;
    if (action === "resetByRecoveryCode") {
      reset = await resetPasswordWithRecoveryCode(
        username,
        String(body.recoveryCode || ""),
        newPassword,
      );
    } else if (action === "resetBySecurityAnswer") {
      reset = await resetPasswordWithSecurityAnswer(
        username,
        String(body.securityAnswer || ""),
        newPassword,
      );
    } else if (action === "resetByToken") {
      reset = await resetPasswordWithAdminToken(token, newPassword);
    } else {
      return recoveryFailure("未知找回方式", 400);
    }

    if (!reset) return recoveryFailure();
    return NextResponse.json(
      { success: true, message: "密码已重置，请使用新密码登录" },
      { headers: { "set-cookie": clearSessionCookieHeader() } },
    );
  } catch (error) {
    console.error("[Account Recovery API Error]", error);
    return recoveryFailure("账号找回服务暂时不可用，请稍后重试", 500);
  }
}
