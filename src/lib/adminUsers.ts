import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  max,
  min,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/db";
import {
  adminAuditLogs,
  favorites,
  favoritePlaylists,
  passwordResetTokens,
  playHistory,
  playlistTracks,
  trackPlayStats,
  userPlaylists,
  users,
} from "@/db/schema";
import { canPerform, type AdminAction } from "./adminPolicy";
import { auditCutoffFor, compactAuditDetail, auditRiskOf } from "./auditLifecycle";
import { hashPassword, verifyPassword, type SessionUser } from "./session";
import { validateNewPassword } from "./accountRecovery";
import {
  ADMIN_LINK_TYPE,
  RECOVERY_CODE_TYPE,
  createAdminResetToken,
} from "./accountRecoveryStore";

/** 需要管理员再次输入自己密码的动作 */
const HIGH_RISK_ACTIONS: AdminAction[] = [
  "setPassword",
  "promote",
  "demote",
  "delete",
];

export class AdminActionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface AdminUserSummary {
  id: number;
  username: string;
  displayName: string | null;
  avatar: string | null;
  isAdmin: boolean;
  status: string;
  disabledReason: string | null;
  disabledUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string | null;
  recoveryCodesRemaining: number;
  hasSecurityQuestion: boolean;
  activeResetLinks: number;
}

export interface AdminUserDetail extends AdminUserSummary {
  stats: {
    favorites: number;
    playlists: number;
    playlistTracks: number;
    history: number;
    totalPlays: number;
  };
}

const toIso = (value: Date | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

async function tokenStatsFor(userIds: number[]) {
  const map = new Map<
    number,
    { recoveryCodesRemaining: number; activeResetLinks: number }
  >();
  if (!userIds.length) return map;
  const rows = await db
    .select({
      userId: passwordResetTokens.userId,
      tokenType: passwordResetTokens.tokenType,
      usedAt: passwordResetTokens.usedAt,
      expiresAt: passwordResetTokens.expiresAt,
    })
    .from(passwordResetTokens)
    .where(inArray(passwordResetTokens.userId, userIds));
  const now = Date.now();
  for (const id of userIds) {
    map.set(id, { recoveryCodesRemaining: 0, activeResetLinks: 0 });
  }
  for (const row of rows) {
    const entry = map.get(row.userId);
    if (!entry) continue;
    if (row.tokenType === RECOVERY_CODE_TYPE && !row.usedAt) {
      entry.recoveryCodesRemaining += 1;
    }
    if (
      row.tokenType === ADMIN_LINK_TYPE &&
      !row.usedAt &&
      row.expiresAt &&
      row.expiresAt.getTime() > now
    ) {
      entry.activeResetLinks += 1;
    }
  }
  return map;
}

export async function listUsers(options: {
  search?: string;
  status?: string;
  role?: string;
  page?: number;
  pageSize?: number;
}): Promise<{
  items: AdminUserSummary[];
  page: number;
  pageSize: number;
  total: number;
  summary: { total: number; active: number; disabled: number; admins: number };
}> {
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = Math.min(100, Math.max(5, Number(options.pageSize) || 20));
  const conditions: SQL[] = [];
  const search = (options.search || "").trim();
  if (search) {
    const pattern = `%${search.replace(/[%_]/g, "\\$&")}%`;
    conditions.push(
      or(ilike(users.username, pattern), ilike(users.displayName, pattern))!,
    );
  }
  if (options.status === "active" || options.status === "disabled") {
    conditions.push(eq(users.status, options.status));
  }
  if (options.role === "admin") conditions.push(eq(users.isAdmin, true));
  if (options.role === "user") conditions.push(eq(users.isAdmin, false));
  const where = conditions.length ? and(...conditions) : undefined;

  const [totalRow] = await db
    .select({ value: count() })
    .from(users)
    .where(where);
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      avatar: users.avatar,
      isAdmin: users.isAdmin,
      status: users.status,
      disabledReason: users.disabledReason,
      disabledUntil: users.disabledUntil,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
      securityQuestion: users.securityQuestion,
    })
    .from(users)
    .where(where)
    .orderBy(desc(users.createdAt), desc(users.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const tokenStats = await tokenStatsFor(rows.map((row) => row.id));
  const items: AdminUserSummary[] = rows.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    avatar: row.avatar,
    isAdmin: row.isAdmin,
    status: row.status || "active",
    disabledReason: row.disabledReason,
    disabledUntil: toIso(row.disabledUntil),
    lastLoginAt: toIso(row.lastLoginAt),
    createdAt: toIso(row.createdAt)!,
    updatedAt: toIso(row.updatedAt),
    recoveryCodesRemaining: tokenStats.get(row.id)?.recoveryCodesRemaining ?? 0,
    hasSecurityQuestion: !!row.securityQuestion,
    activeResetLinks: tokenStats.get(row.id)?.activeResetLinks ?? 0,
  }));

  const [activeRow] = await db
    .select({ value: count() })
    .from(users)
    .where(eq(users.status, "active"));
  const [disabledRow] = await db
    .select({ value: count() })
    .from(users)
    .where(eq(users.status, "disabled"));
  const [adminRow] = await db
    .select({ value: count() })
    .from(users)
    .where(eq(users.isAdmin, true));

  const total = Number(totalRow?.value ?? 0);
  return {
    items,
    page,
    pageSize,
    total,
    summary: {
      total,
      active: Number(activeRow?.value ?? 0),
      disabled: Number(disabledRow?.value ?? 0),
      admins: Number(adminRow?.value ?? 0),
    },
  };
}

export async function getUserDetail(userId: number): Promise<AdminUserDetail | null> {
  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      avatar: users.avatar,
      isAdmin: users.isAdmin,
      status: users.status,
      disabledReason: users.disabledReason,
      disabledUntil: users.disabledUntil,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
      securityQuestion: users.securityQuestion,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) return null;

  const tokenStats = await tokenStatsFor([row.id]);
  const [favoritesRow] = await db
    .select({ value: count() })
    .from(favorites)
    .where(eq(favorites.userId, row.id));
  const [playlistsRow] = await db
    .select({ value: count() })
    .from(userPlaylists)
    .where(eq(userPlaylists.userId, row.id));
  const [tracksRow] = await db
    .select({ value: count() })
    .from(playlistTracks)
    .innerJoin(userPlaylists, eq(playlistTracks.playlistId, userPlaylists.id))
    .where(eq(userPlaylists.userId, row.id));
  const [historyRow] = await db
    .select({ value: count() })
    .from(playHistory)
    .where(eq(playHistory.userId, row.id));
  const [playsRow] = await db
    .select({ value: sql<number>`coalesce(sum(${trackPlayStats.playCount}), 0)` })
    .from(trackPlayStats)
    .where(eq(trackPlayStats.userId, row.id));
  const [favoritePlaylistsRow] = await db
    .select({ value: count() })
    .from(favoritePlaylists)
    .where(eq(favoritePlaylists.userId, row.id));

  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    avatar: row.avatar,
    isAdmin: row.isAdmin,
    status: row.status || "active",
    disabledReason: row.disabledReason,
    disabledUntil: toIso(row.disabledUntil),
    lastLoginAt: toIso(row.lastLoginAt),
    createdAt: toIso(row.createdAt)!,
    updatedAt: toIso(row.updatedAt),
    recoveryCodesRemaining: tokenStats.get(row.id)?.recoveryCodesRemaining ?? 0,
    hasSecurityQuestion: !!row.securityQuestion,
    activeResetLinks: tokenStats.get(row.id)?.activeResetLinks ?? 0,
    stats: {
      favorites: Number(favoritesRow?.value ?? 0) + Number(favoritePlaylistsRow?.value ?? 0),
      playlists: Number(playlistsRow?.value ?? 0),
      playlistTracks: Number(tracksRow?.value ?? 0),
      history: Number(historyRow?.value ?? 0),
      totalPlays: Number(playsRow?.value ?? 0),
    },
  };
}

export async function writeAdminAudit(
  adminUserId: number,
  action: string,
  targetUserId: number | null,
  detail: Record<string, unknown> = {},
): Promise<void> {
  await db.insert(adminAuditLogs).values({
    adminUserId,
    action,
    targetUserId,
    detail: { ...compactAuditDetail(detail), risk: auditRiskOf(action) },
  });
}

/**
 * 删除超过风险分级保留期的审计日志。
 * 手动清理与每日自动清理都复用此函数，避免两套口径漂移。
 */
export async function purgeExpiredAuditLogs(now = new Date()): Promise<number> {
  const highCutoff = auditCutoffFor("user.delete", now);
  const mediumCutoff = auditCutoffFor("user.force_logout", now);
  const lowCutoff = auditCutoffFor("user.enable", now);
  const result = await db.execute(sql`
    DELETE FROM admin_audit_logs
    WHERE
      (action IN ('user.delete','user.set_password','user.promote','user.demote','user.disable') AND created_at < ${highCutoff})
      OR (action IN ('user.force_logout','user.reset_link','system.registration','system.audit_cleanup') AND created_at < ${mediumCutoff})
      OR (action NOT IN ('user.delete','user.set_password','user.promote','user.demote','user.disable','user.force_logout','user.reset_link','system.registration','system.audit_cleanup') AND created_at < ${lowCutoff})
  `);
  return Number(result.rowCount ?? 0);
}

export async function auditLogStats() {
  // Typed aggregates retain the timestamp column's UTC decoder; db.execute()
  // returns raw PostgreSQL strings even when SQL<Date> is asserted in TypeScript.
  const [row] = await db
    .select({
      total: count(),
      oldest: min(adminAuditLogs.createdAt),
      newest: max(adminAuditLogs.createdAt),
      highRisk: sql<number>`count(*) FILTER (WHERE ${adminAuditLogs.action} IN ('user.delete','user.set_password','user.promote','user.demote','user.disable'))`.mapWith(Number),
    })
    .from(adminAuditLogs);
  return {
    total: row?.total ?? 0,
    highRisk: row?.highRisk ?? 0,
    oldest: row?.oldest?.toISOString() ?? null,
    newest: row?.newest?.toISOString() ?? null,
  };
}

async function activeAdminCount(): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(users)
    .where(and(eq(users.isAdmin, true), eq(users.status, "active")));
  return Number(row?.value ?? 0);
}

async function verifyReauth(
  actorId: number,
  reauthPassword: string,
): Promise<boolean> {
  if (!reauthPassword) return false;
  const [row] = await db
    .select({ hash: users.passwordHash })
    .from(users)
    .where(eq(users.id, actorId))
    .limit(1);
  return !!row && verifyPassword(reauthPassword, row.hash);
}

export interface AdminActionPayload {
  reauthPassword?: string;
  newPassword?: string;
  reason?: string;
  until?: string | null;
}

export async function performAdminAction(
  actor: SessionUser,
  targetId: number,
  action: AdminAction,
  payload: AdminActionPayload = {},
): Promise<{ message: string; data?: Record<string, unknown> }> {
  const [target] = await db
    .select({
      id: users.id,
      username: users.username,
      isAdmin: users.isAdmin,
      status: users.status,
      disabledUntil: users.disabledUntil,
    })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);
  if (!target) throw new AdminActionError("目标用户不存在", 404);

  const policy = canPerform(
    { id: actor.id, isAdmin: actor.isAdmin },
    { id: target.id, isAdmin: target.isAdmin, status: target.status || "active" },
    action,
    { activeAdminCount: await activeAdminCount() },
  );
  if (!policy.ok) throw new AdminActionError(policy.reason || "该操作不被允许", 400);

  if (HIGH_RISK_ACTIONS.includes(action)) {
    const ok = await verifyReauth(actor.id, String(payload.reauthPassword || ""));
    if (!ok) {
      throw new AdminActionError("请再次输入当前管理员密码以确认该操作", 403);
    }
  }

  const now = new Date();
  switch (action) {
    case "setPassword": {
      const newPassword = String(payload.newPassword || "");
      const passwordError = validateNewPassword(newPassword);
      if (passwordError) throw new AdminActionError(passwordError, 400);
      await db
        .update(users)
        .set({
          passwordHash: hashPassword(newPassword),
          tokenVersion: sql`${users.tokenVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(users.id, target.id));
      await db
        .update(passwordResetTokens)
        .set({ usedAt: now })
        .where(
          and(
            eq(passwordResetTokens.userId, target.id),
            isNull(passwordResetTokens.usedAt),
          ),
        );
      await writeAdminAudit(actor.id, "user.set_password", target.id);
      return { message: `已为 ${target.username} 设置新密码，旧会话已失效` };
    }
    case "disable": {
      const until = payload.until ? new Date(payload.until) : null;
      if (until && Number.isNaN(until.getTime())) {
        throw new AdminActionError("禁用截止时间格式不正确", 400);
      }
      await db
        .update(users)
        .set({
          status: "disabled",
          disabledReason: payload.reason?.trim() || null,
          disabledUntil: until,
          tokenVersion: sql`${users.tokenVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(users.id, target.id));
      await writeAdminAudit(actor.id, "user.disable", target.id, {
        reason: payload.reason?.trim() || null,
        temporary: !!until,
      });
      return {
        message: until
          ? `已临时禁用 ${target.username}，到期后自动恢复`
          : `已禁用 ${target.username}，其登录与找回均被阻止`,
      };
    }
    case "enable": {
      await db
        .update(users)
        .set({
          status: "active",
          disabledReason: null,
          disabledUntil: null,
          tokenVersion: sql`${users.tokenVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(users.id, target.id));
      await writeAdminAudit(actor.id, "user.enable", target.id);
      return { message: `已启用 ${target.username}` };
    }
    case "forceLogout": {
      await db
        .update(users)
        .set({
          tokenVersion: sql`${users.tokenVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(users.id, target.id));
      await writeAdminAudit(actor.id, "user.force_logout", target.id);
      return { message: `已强制 ${target.username} 的所有设备下线` };
    }
    case "promote": {
      await db
        .update(users)
        .set({
          isAdmin: true,
          tokenVersion: sql`${users.tokenVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(users.id, target.id));
      await writeAdminAudit(actor.id, "user.promote", target.id);
      return { message: `已将 ${target.username} 提升为管理员` };
    }
    case "demote": {
      await db
        .update(users)
        .set({
          isAdmin: false,
          tokenVersion: sql`${users.tokenVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(users.id, target.id));
      await writeAdminAudit(actor.id, "user.demote", target.id);
      return { message: `已取消 ${target.username} 的管理员权限` };
    }
    case "delete": {
      await db.delete(users).where(eq(users.id, target.id));
      await writeAdminAudit(actor.id, "user.delete", target.id, {
        username: target.username,
      });
      return { message: `已删除账号 ${target.username} 及其个人数据` };
    }
    case "createResetLink": {
      const reset = await createAdminResetToken(target.id);
      await writeAdminAudit(actor.id, "user.reset_link", target.id);
      return {
        message: `已为 ${target.username} 生成 15 分钟临时重置链接`,
        data: {
          token: reset.token,
          expiresAt: reset.expiresAt.toISOString(),
          expiresInMinutes: 15,
        },
      };
    }
    default:
      throw new AdminActionError("未知操作", 400);
  }
}

export async function listAuditLogs(options: { page?: number; pageSize?: number; action?: string; adminUserId?: number; targetUserId?: number; from?: string; to?: string }) {
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = Math.min(10000, Math.max(5, Number(options.pageSize) || 30));
  const filters: SQL[] = [];
  if (options.action) filters.push(eq(adminAuditLogs.action, options.action));
  if (options.adminUserId) filters.push(eq(adminAuditLogs.adminUserId, options.adminUserId));
  if (options.targetUserId) filters.push(eq(adminAuditLogs.targetUserId, options.targetUserId));
  if (options.from) filters.push(sql`${adminAuditLogs.createdAt} >= ${new Date(options.from)}`);
  if (options.to) filters.push(sql`${adminAuditLogs.createdAt} <= ${new Date(options.to)}`);
  const where = filters.length ? and(...filters) : undefined;
  const [totalRow] = await db.select({ value: count() }).from(adminAuditLogs).where(where);
  const rows = await db
    .select({
      id: adminAuditLogs.id,
      action: adminAuditLogs.action,
      detail: adminAuditLogs.detail,
      createdAt: adminAuditLogs.createdAt,
      adminUserId: adminAuditLogs.adminUserId,
      targetUserId: adminAuditLogs.targetUserId,
    })
    .from(adminAuditLogs)
    .where(where)
    .orderBy(desc(adminAuditLogs.createdAt), desc(adminAuditLogs.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const relatedIds = [
    ...new Set(
      rows
        .flatMap((row) => [row.adminUserId, row.targetUserId])
        .filter((id): id is number => typeof id === "number"),
    ),
  ];
  const names = new Map<number, string>();
  if (relatedIds.length) {
    const nameRows = await db
      .select({ id: users.id, username: users.username })
      .from(users)
      .where(inArray(users.id, relatedIds));
    for (const row of nameRows) names.set(row.id, row.username);
  }

  return {
    page,
    pageSize,
    total: Number(totalRow?.value ?? 0),
    items: rows.map((row) => ({
      id: row.id,
      action: row.action,
      detail: row.detail,
      createdAt: toIso(row.createdAt),
      adminUsername: row.adminUserId ? names.get(row.adminUserId) ?? "已删除账号" : "系统",
      targetUsername: row.targetUserId
        ? names.get(row.targetUserId) ?? "已删除账号"
        : null,
      targetUserId: row.targetUserId,
    })),
  };
}
