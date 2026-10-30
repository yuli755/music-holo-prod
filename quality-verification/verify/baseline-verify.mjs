// 首次部署数据库初始化验证：在空库执行 db-init.sql 后检查表结构
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { readFileSync } from "node:fs";
const pg = (await import("pg")).default;
const base = (process.env.DATABASE_URL || "").replace(/\/[^/?]+(\?.*)?$/, "/postgres$1");
const admin = new pg.Pool({ connectionString: base });
const dbName = "mh_v_init";
await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
await admin.query(`CREATE DATABASE ${dbName}`);
const pool = new pg.Pool({ connectionString: base.replace(/\/postgres(\?.*)?$/, "/" + dbName + "$1") });
const initSql = readFileSync("database-migrations/db-init.sql", "utf8");
await pool.query(initSql);
const result = await pool.query("SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'");
console.log(`首次初始化: tables=${result.rows[0].n} (期望8)`);
await pool.end();
await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
await admin.end();
