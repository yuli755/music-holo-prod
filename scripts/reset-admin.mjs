#!/usr/bin/env node
/**
 * 管理员密码兜底重置（自托管部署专用）
 * ---------------------------------------------------------------------------
 * 用法：
 *   docker exec -it music-aggregator-app node scripts/reset-admin.mjs admin '新密码'
 *   或：NEW_PASSWORD='新密码' docker exec -it music-aggregator-app node scripts/reset-admin.mjs admin
 *
 * 规则：
 *   - 只允许重置 is_admin=true 的账号；
 *   - 新密码至少 8 位，使用与网页登录一致的 scrypt 哈希；
 *   - 递增 token_version，使其他设备上的旧会话立即失效；
 *   - 核销该账号全部未使用的找回凭证；
 *   - 输出永不包含明文密码。
 */
import { randomBytes, scryptSync } from "node:crypto";
import { pathToFileURL } from "node:url";
import { Client } from "pg";

export function validateNewPassword(value) {
  const length = Array.from(String(value || "")).length;
  if (length < 8) return "新密码至少需要 8 位";
  if (length > 128) return "新密码不能超过 128 位";
  return null;
}

export function hashPassword(value) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(value, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export async function resetAdminPassword(client, username, newPassword) {
  const name = String(username || "").trim();
  if (!name) throw new Error("缺少管理员用户名");
  const passwordError = validateNewPassword(newPassword);
  if (passwordError) throw new Error(passwordError);

  const found = await client.query(
    "SELECT id, username FROM users WHERE username = $1 AND is_admin = true LIMIT 1",
    [name],
  );
  const admin = found.rows?.[0];
  if (!admin) throw new Error("管理员账号不存在或不是管理员");

  const passwordHash = hashPassword(newPassword);
  await client.query(
    "UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2",
    [passwordHash, admin.id],
  );
  await client.query(
    "UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL",
    [admin.id],
  );
  return { id: admin.id, username: admin.username };
}

function connectionString() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const user = process.env.POSTGRES_USER || "postgres";
  const password = process.env.POSTGRES_PASSWORD || "postgres123";
  const database = process.env.POSTGRES_DB || "music_holo";
  const host = process.env.POSTGRES_HOST || "postgres";
  const port = process.env.POSTGRES_PORT || "5432";
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

async function main() {
  const username = process.argv[2];
  const newPassword = process.argv[3] || process.env.NEW_PASSWORD;
  if (!username || !newPassword) {
    console.error("用法：node scripts/reset-admin.mjs <管理员用户名> <新密码>");
    console.error("也可使用 NEW_PASSWORD 环境变量传入新密码，避免出现在命令历史中。");
    process.exitCode = 1;
    return;
  }
  const client = new Client({ connectionString: connectionString() });
  try {
    await client.connect();
    const result = await resetAdminPassword(client, username, newPassword);
    console.log(`管理员密码已重置：${result.username}（其他设备会话已失效）`);
  } catch (error) {
    console.error(`重置失败：${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (invokedPath === import.meta.url) {
  await main();
}
