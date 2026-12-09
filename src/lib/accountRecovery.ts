import { createHash, randomBytes, randomInt } from "node:crypto";
import { SECURITY_QUESTIONS } from "./accountRecoveryQuestions";

export { SECURITY_QUESTIONS };

/** 用户可离线保存的一次性恢复码数量。 */
export const RECOVERY_CODE_COUNT = 8;

/** 去除 0/O/1/I/L 等易混淆字符，降低抄写错误。 */
const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    const left = Array.from({ length: 4 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join("");
    const right = Array.from({ length: 4 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join("");
    codes.add(`${left}-${right}`);
  }
  return [...codes];
}

/** 恢复码比较前统一大小写、空格与分隔符。 */
export function normalizeRecoveryCode(value: string): string {
  return value.trim().toUpperCase().replace(/[\s-]/g, "");
}

/** 找回凭证只保存 SHA-256 摘要；高熵恢复码/管理员 token 不需要可逆加密。 */
export function hashRecoverySecret(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** 密保答案规范化：NFKC、折叠空白、转小写。 */
export function normalizeSecurityAnswer(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** 返回错误文案；合法密码返回 null。 */
export function validateNewPassword(value: string): string | null {
  const length = Array.from(value).length;
  if (length < 8) return "新密码至少需要 8 位";
  if (length > 128) return "新密码不能超过 128 位";
  return null;
}

/** 管理员临时重置链接的原始 token（32 字节，base64url）。 */
export function createResetToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isResetTokenExpired(expiresAt: Date, now: Date = new Date()): boolean {
  return expiresAt.getTime() <= now.getTime();
}
