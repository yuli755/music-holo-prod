import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";

/**
 * 轻量会话认证（零依赖实现）
 * ------------------------------------------------------------------
 * - 口令：scrypt 哈希（node:crypto 内置，无 bcrypt 原生依赖）
 * - 会话：HMAC-SHA256 签名 token，httpOnly cookie，7 天有效
 * - 密钥：AUTH_SECRET 环境变量；未配置时从 DATABASE_URL 派生
 *   （本地开发零配置可用；生产环境应显式设置 AUTH_SECRET，避免更换数据库导致全部会话失效）
 */

export const SESSION_COOKIE = "mh_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function sessionSecret(): string {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  // 派生密钥：对部署稳定（同一 DATABASE_URL 下重启不失效），并在文档中标注生产应显式配置
  const url = process.env.DATABASE_URL || "music-holo-local";
  return createHmac("sha256", "music-holo-session-v1").update(url).digest("hex");
}

/* ---------------- 口令 ---------------- */

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = (stored || "").split(":");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

/* ---------------- 会话 token ---------------- */

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function sign(payload: string): string {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

export interface SessionClaims {
  userId: number;
  tokenVersion: number;
}

export function createSessionToken(userId: number, tokenVersion = 1): string {
  const body = b64url(JSON.stringify({ uid: userId, ver: tokenVersion, exp: Date.now() + SESSION_TTL_MS }));
  return `${body}.${sign(body)}`;
}

/**
 * 解析并校验会话 token。
 * ver 是账号会话版本：密码重置/改密后递增，旧 token 即刻失效。
 * 不带 ver 的旧 token 视为无效，用户需重新登录一次。
 */
export function parseSessionToken(token: string | undefined | null): SessionClaims | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = sign(body);
  if (sig.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString()) as {
      uid?: number;
      ver?: number;
      exp?: number;
    };
    if (typeof parsed.uid !== "number" || typeof parsed.ver !== "number" || typeof parsed.exp !== "number") {
      return null;
    }
    if (parsed.exp < Date.now()) return null;
    return { userId: parsed.uid, tokenVersion: parsed.ver };
  } catch {
    return null;
  }
}

export function verifySessionToken(token: string | undefined | null): number | null {
  return parseSessionToken(token)?.userId ?? null;
}

/* ---------------- 请求侧 ---------------- */

export function sessionCookieHeader(userId: number, tokenVersion = 1): string {
  return `${SESSION_COOKIE}=${createSessionToken(userId, tokenVersion)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
}

export function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function readSessionClaims(request: Request): SessionClaims | null {
  const cookie = request.headers.get("cookie") || "";
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  return parseSessionToken(m?.[1]);
}

export function readSessionUserId(request: Request): number | null {
  return readSessionClaims(request)?.userId ?? null;
}

export interface SessionUser {
  id: number;
  username: string;
  displayName: string | null;
  avatar?: string | null;
  isAdmin: boolean;
  /**
   * 账号状态：active / disabled
   *
   * 可选而非必填：本机（APK）模式下由客户端自行构造会话对象，
   * 不经过服务端 getSessionUser()，那里没有账号状态概念。
   * 服务端返回时始终带这两个字段。
   */
  status?: string;
  /** 是否处于禁用状态（禁用账号不保留任何有效会话） */
  isDisabled?: boolean;
}

/** 从请求解析当前登录用户（未登录、账号被禁用均返回 null） */
export async function getSessionUser(request: Request): Promise<SessionUser | null> {
  const claims = readSessionClaims(request);
  if (!claims) return null;
  const [row] = await db.select().from(users).where(eq(users.id, claims.userId)).limit(1);
  if (!row) return null;
  // 密码重置/改密后 tokenVersion 递增；版本不一致的旧会话立即失效。
  if (row.tokenVersion !== claims.tokenVersion) return null;
  const status = row.status || "active";
  // 被禁用的账号即使持有旧 Cookie 也不得继续使用。
  if (status !== "active") return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    avatar: row.avatar,
    isAdmin: row.isAdmin,
    status,
    isDisabled: false,
  };
}

/** 当前部署是否存在任何用户（决定 register 是否开放与数据是否需要隔离） */
export async function hasAnyUser(): Promise<boolean> {
  const [row] = await db.select({ id: users.id }).from(users).limit(1);
  return !!row;
}
