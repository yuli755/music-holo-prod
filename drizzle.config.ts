import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

/**
 * 数据库连接全部来自环境变量（.env.local 优先，其次 .env），
 * 不再在仓库中硬编码凭据。迁移产物输出到 ./drizzle。
 */
config({ path: ".env.local" });
config({ path: ".env" });

export default defineConfig({
  dialect: "postgresql",
  schema: "./shared-web-app/src/db/schema.ts",
  out: "./database-migrations/drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/music_holo",
  },
});
