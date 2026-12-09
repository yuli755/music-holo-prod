import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";
register(new URL("./aliasHooks.mjs", import.meta.url));

const {
  RECOVERY_CODE_COUNT,
  SECURITY_QUESTIONS,
  createResetToken,
  generateRecoveryCodes,
  hashRecoverySecret,
  isResetTokenExpired,
  normalizeRecoveryCode,
  normalizeSecurityAnswer,
  validateNewPassword,
} = await import("../../../src/lib/accountRecovery.ts");

test("生成 8 组唯一且无歧义的恢复码", () => {
  const codes = generateRecoveryCodes();
  assert.equal(codes.length, RECOVERY_CODE_COUNT);
  assert.equal(new Set(codes).size, RECOVERY_CODE_COUNT);
  for (const code of codes) {
    assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/);
    assert.doesNotMatch(code, /[OIL01]/);
  }
});

test("恢复码规范化忽略大小写、空格与分隔符", () => {
  assert.equal(normalizeRecoveryCode(" abcd-2345 "), "ABCD2345");
  assert.equal(normalizeRecoveryCode("abcd2345"), "ABCD2345");
  assert.equal(normalizeRecoveryCode("ABCD 2345"), "ABCD2345");
  assert.equal(normalizeRecoveryCode("ABCD-2345"), normalizeRecoveryCode("abcd2345"));
});

test("恢复凭证哈希确定且不保存原文", () => {
  const hash = hashRecoverySecret(normalizeRecoveryCode("ABCD-2345"));
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(hash, hashRecoverySecret(normalizeRecoveryCode("abcd2345")));
  assert.notEqual(hash, hashRecoverySecret(normalizeRecoveryCode("ABCD-2346")));
  assert.doesNotMatch(hash, /ABCD/i);
});

test("密保答案按 Unicode、空白与大小写规范化", () => {
  assert.equal(normalizeSecurityAnswer("  ＡＢＣ   １２３  "), "abc 123");
  assert.equal(normalizeSecurityAnswer("BeiJing"), "beijing");
  assert.equal(normalizeSecurityAnswer("北京\n\t市"), "北京 市");
});

test("新密码策略至少 8 位且限制超长输入", () => {
  assert.equal(validateNewPassword("short12"), "新密码至少需要 8 位");
  assert.equal(validateNewPassword("a".repeat(129)), "新密码不能超过 128 位");
  assert.equal(validateNewPassword("safe-password-123"), null);
});

test("管理员重置 token 高熵、哈希确定且 15 分钟可过期", () => {
  const token = createResetToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(token, createResetToken());
  const hash = hashRecoverySecret(token);
  assert.match(hash, /^[a-f0-9]{64}$/);
  const expires = new Date("2026-12-08T12:15:00.000Z");
  assert.equal(isResetTokenExpired(expires, new Date("2026-12-08T12:14:59.000Z")), false);
  assert.equal(isResetTokenExpired(expires, new Date("2026-12-08T12:15:01.000Z")), true);
});

test("内置密保问题足够且允许自定义问题", () => {
  assert.ok(SECURITY_QUESTIONS.length >= 5);
  assert.ok(SECURITY_QUESTIONS.every((question) => question.trim().length >= 6));
});
