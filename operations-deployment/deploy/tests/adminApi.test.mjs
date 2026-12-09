import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (relative) => readFileSync(new URL(relative, import.meta.url), "utf8");
const exists = (relative) => existsSync(new URL(relative, import.meta.url));

const listRoute = "../../../src/app/api/admin/users/route.ts";
const detailRoute = "../../../src/app/api/admin/users/[id]/route.ts";
const actionRoute = "../../../src/app/api/admin/users/[id]/actions/route.ts";
const auditRoute = "../../../src/app/api/admin/audit/route.ts";

test("管理控制台 API 路由齐全", () => {
  for (const route of [listRoute, detailRoute, actionRoute, auditRoute]) {
    assert.equal(exists(route), true, `缺少路由 ${route}`);
  }
  assert.equal(exists("../../../src/lib/adminUsers.ts"), true, "缺少 adminUsers.ts");
  assert.equal(exists("../../../src/lib/adminGuard.ts"), true, "缺少 adminGuard.ts");
});

test("列表接口支持搜索、筛选与分页", () => {
  const source = read(listRoute);
  assert.match(source, /search/);
  assert.match(source, /status/);
  assert.match(source, /role/);
  assert.match(source, /pageSize/);
  assert.match(source, /requireAdmin/);
});

test("动作接口覆盖全部管理动作并对高危动作二次验证", () => {
  const source = read(actionRoute);
  for (const action of ["setPassword", "disable", "enable", "forceLogout", "promote", "demote", "delete", "createResetLink"]) {
    assert.match(source, new RegExp(action), `缺少动作 ${action}`);
  }
  // 路由负责透传 reauthPassword，真正的口令校验在服务端能力层完成。
  assert.match(source, /reauthPassword/);
  assert.match(read("../../../src/lib/adminUsers.ts"), /verifyPassword/);
  assert.match(read("../../../src/lib/adminUsers.ts"), /HIGH_RISK_ACTIONS/);
});

test("服务端能力层写审计并使用策略护栏", () => {
  const source = read("../../../src/lib/adminUsers.ts");
  assert.match(source, /canPerform/);
  assert.match(source, /adminAuditLogs/);
  assert.match(source, /activeAdminCount/);
  assert.match(source, /tokenVersion/);
});

test("接口与详情响应不泄露机密字段", () => {
  for (const route of [listRoute, detailRoute, actionRoute, auditRoute]) {
    const source = read(route);
    assert.doesNotMatch(source, /passwordHash\s*:/, route);
    assert.doesNotMatch(source, /securityAnswerHash\s*:/, route);
    assert.doesNotMatch(source, /tokenHash\s*:/, route);
  }
  const store = read("../../../src/lib/adminUsers.ts");
  assert.doesNotMatch(store, /passwordHash:\s*row\.passwordHash/);
  assert.doesNotMatch(store, /securityAnswerHash,\s*$/m);
});

test("审计接口只返回非敏感字段", () => {
  const source = read(auditRoute);
  assert.match(source, /requireAdmin/);
  assert.match(source, /listAuditLogs/);
  // 清理操作需要二次验证，路由会读取当前管理员密码哈希，但不会返回它。
  assert.match(source, /reauthPassword/);
  // 审计数据在能力层组装，同样不得包含任何口令字段。
  const store = read("../../../src/lib/adminUsers.ts");
  assert.match(store, /adminAuditLogs/);
  // 能力层内部要读写 password_hash（改密/二次验证），但对外返回结构不得包含它。
  assert.doesNotMatch(store, /interface AdminUserSummary \{[^}]*passwordHash/s);
  assert.doesNotMatch(store, /interface AdminUserDetail \{[^}]*passwordHash/s);
});
