import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (relative) => readFileSync(new URL(relative, import.meta.url), "utf8");

const seed = read("../../../src/lib/seedAdmin.ts");
const defaults = read("../../../src/lib/defaultConfig.ts");
const compose = read("../../../docker-compose.yml");
const envExample = read("../../../.env.example");

test("内置管理员口令不再是公开常量，改���首次建号时随机生成", () => {
  // 公开默认值一旦入库，任何人都能登录被重建的管理员账号。
  assert.doesNotMatch(defaults, /Admin_Holo_Music_2025!/);
  assert.doesNotMatch(compose, /Admin_Holo_Music_2025!/);
  assert.doesNotMatch(envExample, /Admin_Holo_Music_2025!/);
  assert.doesNotMatch(seed, /Admin_Holo_Music_2025!/);
  // 改为随机生成并只在建号那一刻打印一次。
  assert.match(seed, /randomBytes|randomUUID/);
  assert.match(seed, /console\.(log|warn)[\s\S]{0,400}(临时口令|初始口令|随机口令)/);
});

test("已有同名管理员账号时绝不修改口令（随机化不影响老账号）", () => {
  // 关键不变式：随机生成只发生在「账号不存在」的建号分支。
  const sameNameBranch = seed.slice(seed.indexOf("if (sameName)"), seed.indexOf("// 2)"));
  assert.ok(sameNameBranch.length > 0, "缺少同名账号分支");
  assert.doesNotMatch(sameNameBranch, /update\(users\)\.set\(\{[^}]*passwordHash/);
  assert.match(sameNameBranch, /return;/);
});

test("导出给客户端的默认配置不再包含任何管理员口令", () => {
  // serializeDefaultConfig 会下发到浏览器，内置口令必须彻底移出清单。
  assert.doesNotMatch(defaults, /adminPassword:\s*"/);
  assert.match(defaults, /adminPassword\??:\s*string/);
});

test("docker-compose 不再把公开默认口令注入容器", () => {
  assert.match(compose, /ADMIN_PASSWORD=\$\{ADMIN_PASSWORD:-\}/);
});

test("环境变量模板明确口令只用于首次建号且不入库", () => {
  assert.match(envExample, /ADMIN_PASSWORD/);
  assert.match(envExample, /不会覆盖|不覆盖|仅.*首次|首次/);
  assert.match(envExample, /\.env.*不入库|不入库/);
});
