// drizzle 基线迁移验证：一次跑完「空库 migrate」「init.sql 后 migrate（幂等）」「双跑幂等」
// 对 node/应用真正连接的实例（= 开发库实例）验证。用完可删，也可留作回归脚本。
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { readFileSync } from "node:fs";
const pg = (await import("pg")).default;
const { drizzle } = await import("drizzle-orm/node-postgres");
const { migrate } = await import("drizzle-orm/node-postgres/migrator");
const base = (process.env.DATABASE_URL || "").replace(/\/[^/?]+(\?.*)?$/, "/postgres$1");
const admin = new pg.Pool({ connectionString: base });

const mk = async (db) => {
  await admin.query(`DROP DATABASE IF EXISTS ${db}`);
  await admin.query(`CREATE DATABASE ${db}`);
  return new pg.Pool({ connectionString: base.replace(/\/postgres(\?.*)?$/, "/" + db + "$1") });
};
const tables = (pool) =>
  pool.query("SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'").then((r) => r.rows[0].n);
const mig = (pool) =>
  migrate(drizzle(pool), { migrationsFolder: "./drizzle" });

const results = [];
const t1 = await mk("mh_v_fresh"); // 全新空库 → migrate（README 承诺的新部署路径）
await mig(t1);
results.push(`空库 migrate: tables=${await tables(t1)} (期望8)`);
await t1.end();
await admin.query("DROP DATABASE IF EXISTS mh_v_fresh");

const initSql = readFileSync("database-migrations/drizzle/0000_baseline.sql", "utf8");
const t2 = await mk("mh_v_init"); // initdb 路径（psql 跑挂载的基线）→ 再 migrate（compose 部署顺序）
await t2.query(initSql);
await mig(t2); // 若基线非幂等或与 initdb 冲突，这里会抛
results.push(`initdb 基线后 migrate: tables=${await tables(t2)} (期望8, 不报错=幂等成立)`);
await t2.end();
await admin.query("DROP DATABASE IF EXISTS mh_v_init");

const t3 = await mk("mh_v_twice"); // 同一基线 migrate 跑两遍（台账去重 + 幂等）
await mig(t3);
await mig(t3);
results.push(`双跑 migrate: tables=${await tables(t3)} (期望8, 第二遍不报错=台账+幂等成立)`);
await t3.end();
await admin.query("DROP DATABASE IF EXISTS mh_v_twice");
await admin.end();
console.log(results.join("\n"));
