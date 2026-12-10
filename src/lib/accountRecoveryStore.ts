import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { passwordResetTokens, users } from "@/db/schema";
import { hashPassword, verifyPassword } from "./session";
import {
  createResetToken,
  generateRecoveryCodes,
  hashRecoverySecret,
  normalizeRecoveryCode,
  normalizeSecurityAnswer,
} from "./accountRecovery";
import { evaluateUserStatus } from "./userStatus";

export const RECOVERY_CODE_TYPE = "recovery_code";
export const ADMIN_LINK_TYPE = "admin_link";
export const ADMIN_RESET_TTL_MS = 15 * 60 * 1000;

type Executor = Pick<typeof db, "insert" | "update" | "delete" | "select">;

async function insertRecoveryCodes(
  executor: Executor,
  userId: number,
  codes: string[],
): Promise<void> {
  await executor.insert(passwordResetTokens).values(
    codes.map((code) => ({
      userId,
      tokenHash: hashRecoverySecret(normalizeRecoveryCode(code)),
      tokenType: RECOVERY_CODE_TYPE,
    })),
  );
}

/** 注册时原子创建用户与首批恢复码；明文仅返回一次。 */
export async function createUserWithRecoveryCodes(input: {
  username: string;
  passwordHash: string;
  displayName?: string | null;
  isAdmin: boolean;
}): Promise<{ row: typeof users.$inferSelect; recoveryCodes: string[] }> {
  const recoveryCodes = generateRecoveryCodes();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(users)
      .values({
        username: input.username,
        passwordHash: input.passwordHash,
        displayName: input.displayName ?? input.username,
        isAdmin: input.isAdmin,
      })
      .returning();
    await insertRecoveryCodes(tx as unknown as Executor, row.id, recoveryCodes);
    return { row, recoveryCodes };
  });
}

/** 重新生成恢复码：旧的未用/已用恢复码全部废弃，避免多套凭证并存。 */
export async function replaceRecoveryCodes(userId: number): Promise<string[]> {
  const recoveryCodes = generateRecoveryCodes();
  return db.transaction(async (tx) => {
    await tx
      .delete(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.userId, userId),
          eq(passwordResetTokens.tokenType, RECOVERY_CODE_TYPE),
        ),
      );
    await insertRecoveryCodes(tx as unknown as Executor, userId, recoveryCodes);
    return recoveryCodes;
  });
}

export async function getRecoveryStatus(userId: number): Promise<{
  recoveryCodesRemaining: number;
  securityQuestion: string | null;
  hasSecurityAnswer: boolean;
}> {
  const [user] = await db
    .select({
      securityQuestion: users.securityQuestion,
      securityAnswerHash: users.securityAnswerHash,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const codes = await db
    .select({ id: passwordResetTokens.id })
    .from(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.userId, userId),
        eq(passwordResetTokens.tokenType, RECOVERY_CODE_TYPE),
        isNull(passwordResetTokens.usedAt),
      ),
    );
  return {
    recoveryCodesRemaining: codes.length,
    securityQuestion: user?.securityQuestion ?? null,
    hasSecurityAnswer: !!user?.securityAnswerHash,
  };
}

export async function setSecurityQuestion(
  userId: number,
  question: string,
  answer: string,
): Promise<void> {
  const normalizedAnswer = normalizeSecurityAnswer(answer);
  if (!normalizedAnswer) throw new Error("密保答案不能为空");
  await db
    .update(users)
    .set({
      securityQuestion: question.trim().slice(0, 120),
      securityAnswerHash: hashPassword(normalizedAnswer),
    })
    .where(eq(users.id, userId));
}

export async function clearSecurityQuestion(userId: number): Promise<void> {
  await db
    .update(users)
    .set({ securityQuestion: null, securityAnswerHash: null })
    .where(eq(users.id, userId));
}

/** 管理员为用户生成 15 分钟临时重置链接；同一用户旧链接立即失效。 */
export async function createAdminResetToken(
  userId: number,
): Promise<{ token: string; expiresAt: Date }> {
  const token = createResetToken();
  const expiresAt = new Date(Date.now() + ADMIN_RESET_TTL_MS);
  await db.transaction(async (tx) => {
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(passwordResetTokens.userId, userId),
          eq(passwordResetTokens.tokenType, ADMIN_LINK_TYPE),
          isNull(passwordResetTokens.usedAt),
        ),
      );
    await tx.insert(passwordResetTokens).values({
      userId,
      tokenHash: hashRecoverySecret(token),
      tokenType: ADMIN_LINK_TYPE,
      expiresAt,
    });
  });
  return { token, expiresAt };
}

/**
 * 被禁用账号不得使用任何找回方式；临时禁用到期则自动恢复后放行。
 * 返回 true 表示账号当前可用。
 */
async function ensureUserUsable(
  userId: number,
  status: string | null,
  disabledUntil: Date | null,
): Promise<boolean> {
  const decision = evaluateUserStatus(status, disabledUntil);
  if (decision.shouldRestore) {
    await db
      .update(users)
      .set({ status: "active", disabledReason: null, disabledUntil: null, updatedAt: new Date() })
      .where(eq(users.id, userId));
    return true;
  }
  return !decision.blocked;
}

async function resetPasswordAndInvalidate(
  userId: number,
  newPasswordHash: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(users)
      .set({
        passwordHash: newPasswordHash,
        tokenVersion: sql`${users.tokenVersion} + 1`,
      })
      .where(eq(users.id, userId))
      .returning({ id: users.id });
    if (!updated) return false;
    // 密码已重置：核销该用户全部未用找回凭证，避免旧恢复码继续有效。
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(passwordResetTokens.userId, userId),
          isNull(passwordResetTokens.usedAt),
        ),
      );
    return true;
  });
}

export async function resetPasswordWithRecoveryCode(
  username: string,
  rawCode: string,
  newPassword: string,
): Promise<boolean> {
  const normalizedCode = normalizeRecoveryCode(rawCode);
  if (!/^[A-Z0-9]{8}$/.test(normalizedCode)) return false;
  const tokenHash = hashRecoverySecret(normalizedCode);
  const newPasswordHash = hashPassword(newPassword);
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select({ id: users.id, status: users.status, disabledUntil: users.disabledUntil })
      .from(users)
      .where(eq(users.username, username))
      .limit(1);
    if (!user) return false;
    if (!(await ensureUserUsable(user.id, user.status, user.disabledUntil))) return false;
    const [active] = await tx
      .select({ id: passwordResetTokens.id })
      .from(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.userId, user.id),
          eq(passwordResetTokens.tokenHash, tokenHash),
          eq(passwordResetTokens.tokenType, RECOVERY_CODE_TYPE),
          isNull(passwordResetTokens.usedAt),
        ),
      )
      .for("update")
      .limit(1);
    if (!active) return false;
    const [updated] = await tx
      .update(users)
      .set({
        passwordHash: newPasswordHash,
        tokenVersion: sql`${users.tokenVersion} + 1`,
      })
      .where(eq(users.id, user.id))
      .returning({ id: users.id });
    if (!updated) return false;
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(passwordResetTokens.userId, user.id),
          isNull(passwordResetTokens.usedAt),
        ),
      );
    return true;
  });
}

export async function resetPasswordWithSecurityAnswer(
  username: string,
  rawAnswer: string,
  newPassword: string,
): Promise<boolean> {
  const normalizedAnswer = normalizeSecurityAnswer(rawAnswer);
  if (!normalizedAnswer) return false;
  const [user] = await db
    .select({
      id: users.id,
      securityAnswerHash: users.securityAnswerHash,
      status: users.status,
      disabledUntil: users.disabledUntil,
    })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);
  if (!user?.securityAnswerHash) return false;
  if (!(await ensureUserUsable(user.id, user.status, user.disabledUntil))) return false;
  if (!verifyPassword(normalizedAnswer, user.securityAnswerHash)) return false;
  return resetPasswordAndInvalidate(user.id, hashPassword(newPassword));
}

export async function resetPasswordWithAdminToken(
  rawToken: string,
  newPassword: string,
): Promise<boolean> {
  if (!rawToken) return false;
  const tokenHash = hashRecoverySecret(rawToken);
  const newPasswordHash = hashPassword(newPassword);
  return db.transaction(async (tx) => {
    const now = new Date();
    const [active] = await tx
      .select({ id: passwordResetTokens.id, userId: passwordResetTokens.userId })
      .from(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.tokenHash, tokenHash),
          eq(passwordResetTokens.tokenType, ADMIN_LINK_TYPE),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, now),
        ),
      )
      .for("update")
      .limit(1);
    if (!active) return false;
    const [target] = await tx
      .select({ id: users.id, status: users.status, disabledUntil: users.disabledUntil })
      .from(users)
      .where(eq(users.id, active.userId))
      .limit(1);
    if (!target) return false;
    if (!(await ensureUserUsable(target.id, target.status, target.disabledUntil))) return false;
    const [updated] = await tx
      .update(users)
      .set({
        passwordHash: newPasswordHash,
        tokenVersion: sql`${users.tokenVersion} + 1`,
      })
      .where(eq(users.id, active.userId))
      .returning({ id: users.id });
    if (!updated) return false;
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(passwordResetTokens.userId, active.userId),
          isNull(passwordResetTokens.usedAt),
        ),
      );
    return true;
  });
}

/** 普通改密：递增会话版本并吊销其他设备；当前设备由路由签发新会话。 */
export async function changePassword(
  userId: number,
  newPassword: string,
): Promise<number | null> {
  const newPasswordHash = hashPassword(newPassword);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(users)
      .set({
        passwordHash: newPasswordHash,
        tokenVersion: sql`${users.tokenVersion} + 1`,
      })
      .where(eq(users.id, userId))
      .returning({ tokenVersion: users.tokenVersion });
    if (!row) return null;
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(passwordResetTokens.userId, userId),
          eq(passwordResetTokens.tokenType, ADMIN_LINK_TYPE),
          isNull(passwordResetTokens.usedAt),
        ),
      );
    return row.tokenVersion;
  });
}
