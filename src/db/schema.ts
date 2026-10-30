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
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("users_username_idx").on(t.username)]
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
