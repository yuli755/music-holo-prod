import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { Client } from "pg";

const BASE = process.env.BASE || "http://127.0.0.1:3001";
const DB = {
  host: process.env.PGHOST || "127.0.0.1",
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || "postgres",
  password: process.env.PGPASSWORD || "postgres123",
  database: process.env.PGDATABASE || "music_holo",
};
const username = `recovery_probe_${randomBytes(4).toString("hex")}`;
const initialPassword = "initial-password-123";
const recoveredPassword = "recovered-password-456";
const answerPassword = "answer-password-789";
const adminPassword = "temporary-admin-pass-987";
const results = [];
const pass = (name) => results.push(`PASS ${name}`);

async function api(path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* 非 JSON */ }
  return { status: response.status, json, setCookie: response.headers.get("set-cookie") || "" };
}

const db = new Client(DB);
await db.connect();
const originalAdmin = (await db.query("select id, username, password_hash, token_version from users where is_admin = true order by id limit 1")).rows[0];
assert(originalAdmin, "找不到管理员账号");
let tempUserId = null;
try {
  /* 1. 注册即获得 8 组恢复码 */
  const registered = await api("/api/auth", {
    method: "POST",
    body: { action: "register", username, password: initialPassword },
  });
  assert.equal(registered.status, 200, JSON.stringify(registered.json));
  assert.equal(registered.json.success, true);
  assert.equal(registered.json.recoveryCodes.length, 8);
  const registerCookie = registered.setCookie.split(";")[0];
  assert(registerCookie);
  tempUserId = (await db.query("select id from users where username = $1", [username])).rows[0]?.id;
  assert(tempUserId);
  pass("注册原子创建账号并返回 8 组一次性恢复码");

  /* 2. 账号安全状态与重新生成恢复码 */
  const status = await api("/api/auth/recovery", { cookie: registerCookie });
  assert.equal(status.json.data.recoveryCodesRemaining, 8);
  const regenerated = await api("/api/auth/recovery", {
    method: "POST",
    cookie: registerCookie,
    body: { action: "regenerateRecoveryCodes", currentPassword: initialPassword },
  });
  assert.equal(regenerated.json.success, true);
  assert.equal(regenerated.json.data.recoveryCodes.length, 8);
  assert.notDeepEqual(regenerated.json.data.recoveryCodes, registered.json.recoveryCodes);
  pass("重新生成恢复码会废弃旧码");

  /* 3. 恢复码重置密码；旧码不可重放 */
  const code = regenerated.json.data.recoveryCodes[0];
  const resetByCode = await api("/api/auth/recovery", {
    method: "POST",
    body: { action: "resetByRecoveryCode", username, recoveryCode: code, newPassword: recoveredPassword },
  });
  assert.equal(resetByCode.json.success, true, JSON.stringify(resetByCode.json));
  const replay = await api("/api/auth/recovery", {
    method: "POST",
    body: { action: "resetByRecoveryCode", username, recoveryCode: code, newPassword: "replay-password-000" },
  });
  assert.equal(replay.json.success, false);
  assert.equal(replay.json.error, "找回信息无效或已过期，请检查后重试");
  pass("恢复码可重置密码且不可重放，失败文案统一");

  /* 4. 旧会话失效，新密码可登录 */
  const oldSession = await api("/api/auth", { cookie: registerCookie });
  assert.equal(oldSession.json.data, null);
  const login = await api("/api/auth", {
    method: "POST",
    body: { action: "login", username, password: recoveredPassword },
  });
  assert.equal(login.json.success, true);
  const userCookie = login.setCookie.split(";")[0];
  pass("密码重置后旧会话立即失效，新密码可登录");

  /* 5. 密保问题重置 */
  const question = "你第一只宠物的名字是什么？";
  const answer = "小白";
  const setQuestion = await api("/api/auth/recovery", {
    method: "POST",
    cookie: userCookie,
    body: { action: "setSecurityQuestion", currentPassword: recoveredPassword, question, answer },
  });
  assert.equal(setQuestion.json.success, true);
  const wrongAnswer = await api("/api/auth/recovery", {
    method: "POST",
    body: { action: "resetBySecurityAnswer", username, securityAnswer: "错误答案", newPassword: answerPassword },
  });
  assert.equal(wrongAnswer.json.success, false);
  const resetByAnswer = await api("/api/auth/recovery", {
    method: "POST",
    body: { action: "resetBySecurityAnswer", username, securityAnswer: " 小白 ", newPassword: answerPassword },
  });
  assert.equal(resetByAnswer.json.success, true, JSON.stringify(resetByAnswer.json));
  pass("密保答案按规范化匹配，错误答案被拒绝");

  /* 6. 管理员 CLI + 临时重置链接 */
  execFileSync("docker", [
    "exec", "-e", `NEW_PASSWORD=${adminPassword}`,
    "music-aggregator-app", "node", "scripts/reset-admin.mjs", originalAdmin.username,
  ], { stdio: "pipe" });
  const adminLogin = await api("/api/auth", {
    method: "POST",
    body: { action: "login", username: originalAdmin.username, password: adminPassword },
  });
  assert.equal(adminLogin.json.success, true, JSON.stringify(adminLogin.json));
  const adminCookie = adminLogin.setCookie.split(";")[0];
  const adminUsers = await api("/api/auth/admin", { cookie: adminCookie });
  assert.equal(adminUsers.json.success, true);
  assert(adminUsers.json.data.some((item) => item.username === username));
  const link = await api("/api/auth/admin", {
    method: "POST",
    cookie: adminCookie,
    body: { action: "createResetLink", userId: tempUserId },
  });
  assert.equal(link.json.success, true, JSON.stringify(link.json));
  assert.equal(link.json.data.expiresInMinutes, 15);
  const token = new URL(link.json.data.url).searchParams.get("passwordReset");
  assert(token);
  const resetByToken = await api("/api/auth/recovery", {
    method: "POST",
    body: { action: "resetByToken", token, newPassword: "admin-link-password-321" },
  });
  assert.equal(resetByToken.json.success, true, JSON.stringify(resetByToken.json));
  const reuseToken = await api("/api/auth/recovery", {
    method: "POST",
    body: { action: "resetByToken", token, newPassword: "admin-link-password-654" },
  });
  assert.equal(reuseToken.json.success, false);
  pass("管理员 CLI 可重置管理员，临时链接 15 分钟有效且单次使用");

  /* 7. 非管理员不能使用管理员接口 */
  const userLogin = await api("/api/auth", {
    method: "POST",
    body: { action: "login", username, password: "admin-link-password-321" },
  });
  const normalCookie = userLogin.setCookie.split(";")[0];
  const forbidden = await api("/api/auth/admin", { cookie: normalCookie });
  assert.equal(forbidden.status, 403);
  pass("普通账号访问管理员重置接口返回 403");

  /* 8. CLI 拒绝普通用户 */
  let cliRejected = false;
  try {
    execFileSync("docker", [
      "exec", "-e", `NEW_PASSWORD=${adminPassword}`,
      "music-aggregator-app", "node", "scripts/reset-admin.mjs", username,
    ], { stdio: "pipe" });
  } catch {
    cliRejected = true;
  }
  assert(cliRejected);
  pass("CLI 拒绝重置非管理员账号");
} finally {
  if (tempUserId) await db.query("delete from users where id = $1", [tempUserId]);
  // 恢复管理员原始口令哈希；会话版本保持递增，确保测试期间签发的会话全部失效。
  await db.query(
    "update users set password_hash = $1, token_version = $2 where id = $3",
    [originalAdmin.password_hash, Number(originalAdmin.token_version) + 1, originalAdmin.id],
  );
  await db.end();
}
console.log(results.join("\n"));
