import { pgTable, text, serial, integer, timestamp, boolean, jsonb, uniqueIndex, index } from "drizzle-orm/pg-core";

/* ============================ 用户与认证 ============================ */

/** 用户（scrypt 口令哈希，node:crypto 实现，无原生依赖） */
export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    username: text("username").notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: text("display_name"),
    avatar: text("avatar"),
    isAdmin: boolean("is_admin").notNull().default(false),
    /** 密码重置/改密后递增；会话 token 版本不匹配时立即失效。 */
    tokenVersion: integer("token_version").notNull().default(1),
    /** 密保问题（方案 4） */
    securityQuestion: text("security_question"),
    /** 密保答案的 scrypt 哈希（方案 4） */
    securityAnswerHash: text("security_answer_hash"),
    /** 账号状态：active / disabled（管理控制台可禁用） */
    status: text("status").notNull().default("active"),
    /** 禁用原因（管理员填写） */
    disabledReason: text("disabled_reason"),
    /** 临时禁用截止时间；为空表示永久禁用，到期后自动恢复 */
    disabledUntil: timestamp("disabled_until"),
    /** 最后登录时间 */
    lastLoginAt: timestamp("last_login_at"),
    /** 资料最后变更时间 */
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("users_username_idx").on(t.username)]
);

/**
 * 管理控制台操作审计
 * ------------------------------------------------------------------
 * 只记录「谁、何时、对谁、做了什么」，绝不保存密码、恢复码或任何哈希。
 */
/** P2 系统配置（管理员可在线调整的非机密配置）。 */
/** 服务端音源/端点健康事件（旁路数据，可定期清理）。 */
export const healthEvents = pgTable(
  "health_events",
  {
    id: serial("id").primaryKey(),
    endpointId: text("endpoint_id").notNull(),
    scope: text("scope").notNull(),
    platform: text("platform"),
    quality: text("quality"),
    ok: boolean("ok").notNull(),
    latencyMs: integer("latency_ms").notNull().default(0),
    status: integer("status"),
    error: text("error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("health_events_created_idx").on(t.createdAt), index("health_events_endpoint_idx").on(t.endpointId, t.createdAt)],
);

export const systemSettings = pgTable(
  "system_settings",
  {
    key: text("key").primaryKey(),
    value: jsonb("value").notNull().default({}),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
);

export const adminAuditLogs = pgTable(
  "admin_audit_logs",
  {
    id: serial("id").primaryKey(),
    adminUserId: integer("admin_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    /** 目标用户 id；账号被删除后仍保留痕迹 */
    targetUserId: integer("target_user_id"),
    detail: jsonb("detail").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("admin_audit_logs_created_idx").on(t.createdAt)]
);

/**
 * 密码找回凭证（方案 1 / 2 共用）
 * - recovery_code：用户离线保存的一次性恢复码，长期有效直到被使用或重新生成
 * - admin_link：管理员生成的 15 分钟临时重置链接
 * 表中只保存凭证 SHA-256 摘要，不保存原文。
 */
export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    tokenType: text("token_type").notNull(),
    expiresAt: timestamp("expires_at"),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("password_reset_tokens_user_type_idx").on(t.userId, t.tokenType),
    uniqueIndex("password_reset_tokens_token_hash_idx").on(t.tokenHash),
  ]
);

/* ============================ 音源 ============================ */

// 自定义音源（LX 兼容脚本）——全局资源，由管理员维护，不按用户隔离
export const customSources = pgTable("custom_sources", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  version: text("version").notNull().default("1.0.0"),
  author: text("author").default("User"),
  description: text("description"),
  code: text("code").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  supportedPlatforms: jsonb("supported_platforms").$type<string[]>().default([]),
  isBuiltin: boolean("is_builtin").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/* ============================ 用户数据（userId 隔离） ============================ */

export const userPlaylists = pgTable(
  "user_playlists",
  {
    id: serial("id").primaryKey(),
    // 归属用户；null = 认领前的存量数据（首个用户登录时自动认领）
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    cover: text("cover"),
    description: text("description"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("user_playlists_user_idx").on(t.userId)]
);

export const playlistTracks = pgTable(
  "playlist_tracks",
  {
    id: serial("id").primaryKey(),
    // 歌单外键（旧版误用 serial 自建序列，已改为真正的整型外键，随歌单级联删除）
    playlistId: integer("playlist_id")
      .notNull()
      .references(() => userPlaylists.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    trackData: jsonb("track_data").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("playlist_tracks_playlist_idx").on(t.playlistId)]
);

export const playHistory = pgTable(
  "play_history",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    trackData: jsonb("track_data").notNull(),
    playedAt: timestamp("played_at").defaultNow().notNull(),
    /**
     * 同一首歌连续播放时的合并计数：
     * 「最近播放」是流水视图，同一首歌听 10 遍若写 10 行会把列表瞬间刷满，
     * 因此同一 (用户, 平台, 曲目) 在 MERGE_WINDOW_MINUTES 分钟内重复播放只累加本列、不新增行。
     * 跨窗口的再次播放仍会新增流水行。默认 1 兼容历史行。
     */
    playCount: integer("play_count").notNull().default(1),
  },
  (t) => [index("play_history_user_idx").on(t.userId), index("play_history_track_idx").on(t.userId, t.platform)]
);

/**
 * 曲目累计播放次数（跨 90 天历史保留期）
 * ------------------------------------------------------------------
 * 为什么不直接 COUNT(play_history)：
 *   play_history 有 90 天保留策略，历史行会被定期清理；
 *   若统计口径挂在流水表上，「总播放次数」会随清理一起缩水。
 * 因此单独维护一份累计计数：每次记录播放时 upsert 累加，与本表同生共死。
 */
export const trackPlayStats = pgTable(
  "track_play_stats",
  {
    id: serial("id").primaryKey(),
    // 归属用户；null = 开放模式（系统尚无用户）的共享统计
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    trackId: text("track_id").notNull(),
    /** 最近一次播放的快照，用于排行榜直接渲染，无需回表 join 历史 */
    trackData: jsonb("track_data").notNull(),
    playCount: integer("play_count").notNull().default(0),
    lastPlayedAt: timestamp("last_played_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("track_play_stats_owner_track_idx").on(t.userId, t.platform, t.trackId),
    index("track_play_stats_count_idx").on(t.userId, t.playCount),
  ]
);

// 我的收藏（按 用户 + 平台 + 原生 ID 唯一）
export const favorites = pgTable(
  "favorites",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    trackId: text("track_id").notNull(),
    trackData: jsonb("track_data").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("favorites_user_platform_track_idx").on(t.userId, t.platform, t.trackId)]
);

// 收藏的榜单歌单（按 用户 + 平台 + 来源 ID 唯一；曲目播放时实时拉取，不存快照）
export const favoritePlaylists = pgTable(
  "favorite_playlists",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    sourceId: text("source_id").notNull(),
    name: text("name").notNull(),
    cover: text("cover"),
    description: text("description"),
    updateFreq: text("update_freq"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("favorite_playlists_user_platform_source_idx").on(t.userId, t.platform, t.sourceId)]
);

/* ============================ 云同步（P0 第 3 步） ============================ */

/**
 * 用户偏好云副本
 * ------------------------------------------------------------------
 * 本地持久化（localStorage）是离线缓存，云端这份是权威副本：
 * 登录后拉取覆盖本地、本地改动推送合并，多端之间按「字段级 last-write-wins」合并。
 * 仅存偏好，绝不存歌词正文 / 图片内容之外的用户文件。
 */
export const userPreferences = pgTable(
  "user_preferences",
  {
    userId: integer("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 偏好快照（与 PersistedSettings 同构的 JSON） */
    settings: jsonb("settings").notNull().default({}),
    /** 最近一次同步（push/pull）时间，供客户端四态展示 */
    syncedAt: timestamp("synced_at"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  }
);

/**
 * 用户背景图片云副本
 * ------------------------------------------------------------------
 * 背景图此前仅存 localStorage（换设备即丢）；登录后上云，
 * 客户端保留本地压缩版作为离线缓存，云端存原始 dataURL。
 */
export const userBgImages = pgTable(
  "user_bg_images",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull().default("背景图"),
    dataUrl: text("data_url").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("user_bg_images_user_idx").on(t.userId, t.sortOrder)]
);
