-- ============================================================================
-- Music Holo · 数据库基线迁移（单一文件，squash 自原数据纠错迁移）
-- ----------------------------------------------------------------------------
-- 由 `db/schema.ts` 经 drizzle-kit generate 生成骨架后改写为「幂等版」：
--   * 全部语句 CREATE ... IF NOT EXISTS / ADD COLUMN IF NOT EXISTS /
--     约束先查 pg_constraint，可安全重复执行（旧库补齐、空库建表）。
--   * 本文件同时挂载为 docker-compose 的 initdb 脚本（/docker-entrypoint-initdb.d/），
--     与 src/lib/ensureSchema.ts（旧卷运行时自愈）语义等价：migrate 与 initdb
--     消费同一文件，保证「无论哪条路径先建库，结果 schema 一致」。
--   * track_play_stats 唯一键带 NULLS NOT DISTINCT（PG15+），老版本自动降级，
--     与 ensureSchema 行为完全一致。
-- 重新生成方式（改 schema.ts 后）：
--   node node_modules/drizzle-kit/bin.cjs generate
--   —— 之后的 diff 增量请同样保持幂等写法（生成器只产非幂等 SQL）。
-- 历史记录说明：原 0000_volatile_madrox / 0001_public_silver_sable /
--   0002_track_play_stats 三级链存在致命缺陷——users 表缺 avatar 列
--   （该列当年靠 ensureSchema 静默补上），且非幂等、与 init.sql 组合会撞车。
--   现 squash 为单一基线，旧链已从 git 之外移除前已备份。等价数据修复
--   （avatar/play_count）以 ADD COLUMN IF NOT EXISTS 保留在本文件内。
-- ============================================================================

CREATE TABLE IF NOT EXISTS "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"display_name" text,
	"avatar" text,
	"is_admin" boolean DEFAULT false NOT NULL,
	"token_version" integer DEFAULT 1 NOT NULL,
	"security_question" text,
	"security_answer_hash" text,
	"status" text DEFAULT 'active' NOT NULL,
	"disabled_reason" text,
	"disabled_until" timestamp,
	"last_login_at" timestamp,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatar" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "token_version" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "security_question" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "security_answer_hash" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'active' NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "disabled_reason" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "disabled_until" timestamp;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_login_at" timestamp;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "updated_at" timestamp DEFAULT now() NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "health_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"endpoint_id" text NOT NULL,
	"scope" text NOT NULL,
	"platform" text,
	"quality" text,
	"ok" boolean NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"status" integer,
	"error" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "health_events" ADD COLUMN IF NOT EXISTS "platform" text;
--> statement-breakpoint
ALTER TABLE "health_events" ADD COLUMN IF NOT EXISTS "quality" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "system_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "admin_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"admin_user_id" integer,
	"action" text NOT NULL,
	"target_user_id" integer,
	"detail" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"token_hash" text NOT NULL,
	"token_type" text NOT NULL,
	"expires_at" timestamp,
	"used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "custom_sources" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"version" text DEFAULT '1.0.0' NOT NULL,
	"author" text DEFAULT 'User',
	"description" text,
	"code" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"supported_platforms" jsonb DEFAULT '[]'::jsonb,
	"is_builtin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_playlists" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"name" text NOT NULL,
	"cover" text,
	"description" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "playlist_tracks" (
	"id" serial PRIMARY KEY NOT NULL,
	"playlist_id" integer NOT NULL,
	"platform" text NOT NULL,
	"track_data" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "play_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"platform" text NOT NULL,
	"track_data" jsonb NOT NULL,
	"played_at" timestamp DEFAULT now() NOT NULL,
	"play_count" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "play_history" ADD COLUMN IF NOT EXISTS "play_count" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "track_play_stats" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"platform" text NOT NULL,
	"track_id" text NOT NULL,
	"track_data" jsonb NOT NULL,
	"play_count" integer DEFAULT 0 NOT NULL,
	"last_played_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "favorites" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"platform" text NOT NULL,
	"track_id" text NOT NULL,
	"track_data" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "favorite_playlists" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"platform" text NOT NULL,
	"source_id" text NOT NULL,
	"name" text NOT NULL,
	"cover" text,
	"description" text,
	"update_freq" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);

-- 索引（幂等） ---------------------------------------------------------------
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_username_idx" ON "users" USING btree ("username");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "health_events_created_idx" ON "health_events" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "health_events_endpoint_idx" ON "health_events" USING btree ("endpoint_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "admin_audit_logs_created_idx" ON "admin_audit_logs" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "password_reset_tokens_user_type_idx" ON "password_reset_tokens" USING btree ("user_id","token_type");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "password_reset_tokens_token_hash_idx" ON "password_reset_tokens" USING btree ("token_hash");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "favorite_playlists_user_platform_source_idx" ON "favorite_playlists" USING btree ("user_id","platform","source_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "favorites_user_platform_track_idx" ON "favorites" USING btree ("user_id","platform","track_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "play_history_user_idx" ON "play_history" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "play_history_track_idx" ON "play_history" USING btree ("user_id","platform");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "playlist_tracks_playlist_idx" ON "playlist_tracks" USING btree ("playlist_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_playlists_user_idx" ON "user_playlists" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "track_play_stats_count_idx" ON "track_play_stats" USING btree ("user_id","play_count");
--> statement-breakpoint
DO $$
BEGIN
  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS "track_play_stats_owner_track_idx"
      ON "track_play_stats" USING btree ("user_id","platform","track_id") NULLS NOT DISTINCT;
  EXCEPTION WHEN syntax_error OR feature_not_supported THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "track_play_stats_owner_track_idx"
      ON "track_play_stats" USING btree ("user_id","platform","track_id");
  END;
END $$;

-- 外键（幂等添加，级联删除） --------------------------------------------------
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'favorite_playlists_user_id_users_id_fk') THEN
    ALTER TABLE "favorite_playlists" ADD CONSTRAINT "favorite_playlists_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'favorites_user_id_users_id_fk') THEN
    ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'play_history_user_id_users_id_fk') THEN
    ALTER TABLE "play_history" ADD CONSTRAINT "play_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'playlist_tracks_playlist_id_user_playlists_id_fk') THEN
    ALTER TABLE "playlist_tracks" ADD CONSTRAINT "playlist_tracks_playlist_id_user_playlists_id_fk" FOREIGN KEY ("playlist_id") REFERENCES "public"."user_playlists"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'track_play_stats_user_id_users_id_fk') THEN
    ALTER TABLE "track_play_stats" ADD CONSTRAINT "track_play_stats_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_playlists_user_id_users_id_fk') THEN
    ALTER TABLE "user_playlists" ADD CONSTRAINT "user_playlists_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'password_reset_tokens_user_id_users_id_fk') THEN
    ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_audit_logs_admin_user_id_users_id_fk') THEN
    ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_admin_user_id_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;
