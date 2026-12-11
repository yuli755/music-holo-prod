import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * 运行时自愈建表（幂等 DDL）
 * ------------------------------------------------------------------
 * 为什么需要它：
 *   1) 数据卷若从未跑过 initdb（Compose 首次部署会挂载 database-migrations/db-init.sql）
 *      也没有人执行过 migrate，数据库是空库，登录会直接报
 *      relation "users" does not exist；
 *   2) 旧数据卷是「以前建的表」，缺少后来新增的列（例如 users.avatar），
 *      登录会报 column "avatar" does not exist。
 *   两种情况的共同点是：容器镜像里已经有正确的表结构定义，只是数据库没跟上。
 *   因此这里在服务启动/首次认证请求时执行一次幂等 DDL，让旧库自动补齐、空库自动建表，
 *   保证「初始化账号一定能登录」。
 *
 * 说明：全部语句均为 CREATE ... IF NOT EXISTS / ADD COLUMN IF NOT EXISTS，
 *      重复执行安全；失败不缓存，下次调用自动重试。
 */

/** 用户与音源：基础表 */
const DDL_TABLES = `
CREATE TABLE IF NOT EXISTS users (
  id                   serial PRIMARY KEY,
  username             text NOT NULL,
  password_hash        text NOT NULL,
  display_name         text,
  avatar               text,
  is_admin             boolean DEFAULT false NOT NULL,
  token_version        integer DEFAULT 1 NOT NULL,
  security_question    text,
  security_answer_hash text,
  status               text DEFAULT 'active' NOT NULL,
  disabled_reason      text,
  disabled_until       timestamp,
  last_login_at        timestamp,
  updated_at           timestamp DEFAULT now() NOT NULL,
  created_at           timestamp DEFAULT now() NOT NULL
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version integer DEFAULT 1 NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS security_question text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS security_answer_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS status text DEFAULT 'active' NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled_reason text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled_until timestamp;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at timestamp;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at timestamp DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS health_events (
  id          serial PRIMARY KEY,
  endpoint_id text NOT NULL,
  scope       text NOT NULL,
  platform    text,
  quality     text,
  ok          boolean NOT NULL,
  latency_ms  integer DEFAULT 0 NOT NULL,
  status      integer,
  error       text,
  created_at  timestamp DEFAULT now() NOT NULL
);
-- 旧卷健康表没有维度列：按平台/音质聚合依赖这两列，必须幂等补齐
ALTER TABLE health_events ADD COLUMN IF NOT EXISTS platform text;
ALTER TABLE health_events ADD COLUMN IF NOT EXISTS quality text;

CREATE TABLE IF NOT EXISTS system_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id             serial PRIMARY KEY,
  admin_user_id  integer,
  action         text NOT NULL,
  target_user_id integer,
  detail         jsonb DEFAULT '{}'::jsonb,
  created_at     timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id         serial PRIMARY KEY,
  user_id    integer NOT NULL,
  token_hash text NOT NULL,
  token_type text NOT NULL,
  expires_at timestamp,
  used_at    timestamp,
  created_at timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_sources (
  id                  serial PRIMARY KEY,
  name                text NOT NULL,
  version             text DEFAULT '1.0.0' NOT NULL,
  author              text DEFAULT 'User',
  description         text,
  code                text NOT NULL,
  enabled             boolean DEFAULT true NOT NULL,
  supported_platforms jsonb DEFAULT '[]'::jsonb,
  is_builtin          boolean DEFAULT false NOT NULL,
  created_at          timestamp DEFAULT now() NOT NULL,
  updated_at          timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS user_playlists (
  id          serial PRIMARY KEY,
  user_id     integer,
  name        text NOT NULL,
  cover       text,
  description text,
  created_at  timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS playlist_tracks (
  id          serial PRIMARY KEY,
  playlist_id integer NOT NULL,
  platform    text NOT NULL,
  track_data  jsonb NOT NULL,
  created_at  timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS play_history (
  id         serial PRIMARY KEY,
  user_id    integer,
  platform   text NOT NULL,
  track_data jsonb NOT NULL,
  played_at  timestamp DEFAULT now() NOT NULL,
  play_count integer DEFAULT 1 NOT NULL
);
ALTER TABLE play_history ADD COLUMN IF NOT EXISTS play_count integer DEFAULT 1 NOT NULL;

CREATE TABLE IF NOT EXISTS track_play_stats (
  id             serial PRIMARY KEY,
  user_id        integer,
  platform       text NOT NULL,
  track_id       text NOT NULL,
  track_data     jsonb NOT NULL,
  play_count     integer DEFAULT 0 NOT NULL,
  last_played_at timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS favorites (
  id         serial PRIMARY KEY,
  user_id    integer,
  platform   text NOT NULL,
  track_id   text NOT NULL,
  track_data jsonb NOT NULL,
  created_at timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS favorite_playlists (
  id          serial PRIMARY KEY,
  user_id     integer,
  platform    text NOT NULL,
  source_id   text NOT NULL,
  name        text NOT NULL,
  cover       text,
  description text,
  update_freq text,
  created_at  timestamp DEFAULT now() NOT NULL
);

/* 云同步（P0 第 3 步）：用户偏好云副本 + 背景图片云副本 */
CREATE TABLE IF NOT EXISTS user_preferences (
  user_id    integer PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  settings   jsonb NOT NULL DEFAULT '{}'::jsonb,
  synced_at  timestamp,
  updated_at timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS user_bg_images (
  id         serial PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name       text NOT NULL DEFAULT '背景图',
  data_url   text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp DEFAULT now() NOT NULL,
  updated_at timestamp DEFAULT now() NOT NULL
);
`;

/** 索引 */
const DDL_INDEXES = `
CREATE UNIQUE INDEX IF NOT EXISTS users_username_idx ON users (username);
CREATE INDEX IF NOT EXISTS health_events_created_idx ON health_events (created_at);
CREATE INDEX IF NOT EXISTS health_events_endpoint_idx ON health_events (endpoint_id, created_at);
CREATE INDEX IF NOT EXISTS admin_audit_logs_created_idx ON admin_audit_logs (created_at);
CREATE INDEX IF NOT EXISTS password_reset_tokens_user_type_idx ON password_reset_tokens (user_id, token_type);
CREATE UNIQUE INDEX IF NOT EXISTS password_reset_tokens_token_hash_idx ON password_reset_tokens (token_hash);
CREATE INDEX IF NOT EXISTS user_playlists_user_idx ON user_playlists (user_id);
CREATE INDEX IF NOT EXISTS playlist_tracks_playlist_idx ON playlist_tracks (playlist_id);
CREATE INDEX IF NOT EXISTS play_history_user_idx ON play_history (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS favorites_user_platform_track_idx ON favorites (user_id, platform, track_id);
CREATE UNIQUE INDEX IF NOT EXISTS favorite_playlists_user_platform_source_idx ON favorite_playlists (user_id, platform, source_id);
CREATE INDEX IF NOT EXISTS play_history_track_idx ON play_history (user_id, platform);
-- 「累计播放次数」唯一键：NULLS NOT DISTINCT 让开放模式（user_id 为 null）的统计也能正确去重累加（PostgreSQL 15+）。
-- 老版本数据库不支持该子句时，下面的 DO 块会自动降级为普通唯一索引（开放模式下的并发累加由应用层「先查后写」兜底）。
DO $$
BEGIN
  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS track_play_stats_owner_track_idx
      ON track_play_stats (user_id, platform, track_id) NULLS NOT DISTINCT;
  EXCEPTION WHEN syntax_error OR feature_not_supported THEN
    CREATE UNIQUE INDEX IF NOT EXISTS track_play_stats_owner_track_idx
      ON track_play_stats (user_id, platform, track_id);
  END;
END $$;
CREATE INDEX IF NOT EXISTS track_play_stats_count_idx ON track_play_stats (user_id, play_count);
`;

/** 外键（级联删除）；旧库可能已存在同名约束，故先判断 */
const DDL_CONSTRAINTS = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_playlists_user_id_users_id_fk') THEN
    ALTER TABLE user_playlists ADD CONSTRAINT user_playlists_user_id_users_id_fk
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'playlist_tracks_playlist_id_user_playlists_id_fk') THEN
    ALTER TABLE playlist_tracks ADD CONSTRAINT playlist_tracks_playlist_id_user_playlists_id_fk
      FOREIGN KEY (playlist_id) REFERENCES user_playlists (id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'play_history_user_id_users_id_fk') THEN
    ALTER TABLE play_history ADD CONSTRAINT play_history_user_id_users_id_fk
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'favorites_user_id_users_id_fk') THEN
    ALTER TABLE favorites ADD CONSTRAINT favorites_user_id_users_id_fk
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'favorite_playlists_user_id_users_id_fk') THEN
    ALTER TABLE favorite_playlists ADD CONSTRAINT favorite_playlists_user_id_users_id_fk
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'track_play_stats_user_id_users_id_fk') THEN
    ALTER TABLE track_play_stats ADD CONSTRAINT track_play_stats_user_id_users_id_fk
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'password_reset_tokens_user_id_users_id_fk') THEN
    ALTER TABLE password_reset_tokens ADD CONSTRAINT password_reset_tokens_user_id_users_id_fk
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_audit_logs_admin_user_id_users_id_fk') THEN
    ALTER TABLE admin_audit_logs ADD CONSTRAINT admin_audit_logs_admin_user_id_users_id_fk
      FOREIGN KEY (admin_user_id) REFERENCES users (id) ON DELETE SET NULL;
  END IF;
END $$;
`;

let schemaPromise: Promise<void> | null = null;
let lastLoggedError: string | null = null;

async function runEnsure(): Promise<void> {
  await db.execute(sql.raw(DDL_TABLES));
  await db.execute(sql.raw(DDL_INDEXES));
  await db.execute(sql.raw(DDL_CONSTRAINTS));
}

/** 保证数据库表结构就绪（幂等；失败不缓存，下次自动重试） */
export async function ensureSchemaReady(): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = runEnsure().catch((e: unknown) => {
      schemaPromise = null;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastLoggedError) {
        lastLoggedError = msg;
        console.warn("[Schema] 数据表结构自愈暂未完成，稍后会自动重试：", msg);
      }
    });
  }
  return schemaPromise;
}

/** 仅用于测试/诊断：重置缓存，强制下次调用重新执行 DDL */
export function resetEnsureSchemaCache(): void {
  schemaPromise = null;
  lastLoggedError = null;
}
