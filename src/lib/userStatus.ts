/**
 * 账号状态判定（纯函数）
 * ------------------------------------------------------------------
 * status: active | disabled
 * disabledUntil: 可空；为空表示永久禁用，非空且已过期表示临时禁用自动恢复。
 * 登录、找回、控制台三处共用同一套口径，避免“禁用后还能用恢复码改密码”这类绕过。
 */

export type UserStatus = "active" | "disabled";

export interface StatusDecision {
  /** 是否禁止继续（登录 / 找回） */
  blocked: boolean;
  /** 统一对外文案 */
  reason?: string;
  /** 是否需要把账号自动恢复为 active */
  shouldRestore: boolean;
}

export const DISABLED_ACCOUNT_MESSAGE = "账号已被禁用";

export function evaluateUserStatus(
  status: string | null | undefined,
  disabledUntil: Date | null | undefined,
  now: Date = new Date(),
): StatusDecision {
  if ((status || "active") !== "disabled") {
    return { blocked: false, shouldRestore: false };
  }
  if (disabledUntil && disabledUntil.getTime() <= now.getTime()) {
    return { blocked: false, shouldRestore: true };
  }
  return { blocked: true, reason: DISABLED_ACCOUNT_MESSAGE, shouldRestore: false };
}
