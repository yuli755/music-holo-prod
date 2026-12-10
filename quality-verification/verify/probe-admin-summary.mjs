/**
 * 操作审计 / 系统面板接口回归探针（真实容器 3001 端口）
 * 目标：验证 2026-12-09 修复后 /api/admin/audit 与 /api/admin/system 不再 500，
 * 并返回可解析的 JSON（含 UTC ISO 时间字段）。
 */
const BASE = process.env.BASE || "http://127.0.0.1:3001";
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

if (!ADMIN_PASSWORD) {
  console.error("缺少环境变量 ADMIN_PASSWORD");
  process.exit(2);
}

const results = [];
const record = (ok, name, extra = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  if (!ok) process.exitCode = 1;
};

const cookieOf = (headers) => (headers.getSetCookie?.() || headers.raw?.()["set-cookie"] || [])[0]?.split(";")[0] || "";

// 1) 未登录访问必须是 401 且 JSON 可解析（不能是空响应）
for (const path of ["/api/admin/audit?page=1&pageSize=30", "/api/admin/system"]) {
  const unauth = await fetch(`${BASE}${path}`);
  const json = await unauth.json().catch(() => null);
  record(unauth.status === 401 && json?.success === false, `未登录 ${path.split("?")[0]} 返回 401 可解析 JSON`, `status=${unauth.status}`);
}

// 2) 管理员登录拿真实会话
const login = await fetch(`${BASE}/api/auth`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ action: "login", username: ADMIN_USERNAME, password: ADMIN_PASSWORD }),
});
const loginJson = await login.json().catch(() => null);
record(loginJson?.success === true, "管理员登录成功", loginJson?.error || "");
const cookie = cookieOf(login.headers);
if (!cookie) {
  console.error("未取得会话 Cookie");
  process.exit(1);
}

// 3) 审计接口：200 + success + 分页/统计字段 + ISO 时间
const audit = await fetch(`${BASE}/api/admin/audit?page=1&pageSize=30`, { headers: { cookie } });
const auditJson = await audit.json().catch(() => null);
const auditData = auditJson?.data;
record(audit.status === 200 && auditJson?.success === true, "操作审计 GET 返回 200 且 success", `status=${audit.status}`);
record(Array.isArray(auditData?.items), "审计返回 items 数组", `items=${typeof auditData?.items}`);
record(typeof auditData?.total === "number", "审计返回总数");
record(
  auditData?.stats && typeof auditData.stats.total === "number" && typeof auditData.stats.highRisk === "number",
  "审计统计 total/highRisk 为数字",
  JSON.stringify(auditData?.stats ?? null),
);
const isoOk = (value) => value == null || (typeof value === "string" && !Number.isNaN(Date.parse(value)) && value.endsWith("Z"));
record(
  isoOk(auditData?.stats?.oldest) && isoOk(auditData?.stats?.newest),
  "审计统计时间为 UTC ISO 或 null（原 500 根因）",
  `oldest=${auditData?.stats?.oldest} newest=${auditData?.stats?.newest}`,
);

// 4) 系统面板接口：200 + 各分区数据 + 健康摘要时间可为 null/ISO
const system = await fetch(`${BASE}/api/admin/system`, { headers: { cookie } });
const systemJson = await system.json().catch(() => null);
const systemData = systemJson?.data;
record(system.status === 200 && systemJson?.success === true, "系统面板 GET 返回 200 且 success", `status=${system.status}`);
record(systemData?.database && typeof systemData.database.ok === "boolean", "系统面板返回数据库健康", JSON.stringify(systemData?.database ?? null));
record(typeof systemData?.users?.total === "number", "系统面板返回用户总数");
record(
  typeof systemData?.sources?.total === "number" && typeof systemData?.sources?.enabled === "number",
  "系统面板返回音源总数/启用数",
);
record(typeof systemData?.registration?.enabled === "boolean", "系统面板返回注册策略");
record(Array.isArray(systemData?.health?.endpoints), "系统面板返回健康摘要数组", `endpoints=${typeof systemData?.health?.endpoints}`);
record(
  (systemData?.health?.endpoints ?? []).every((item) => item.lastSeen == null || (typeof item.lastSeen === "string" && item.lastSeen.endsWith("Z"))),
  "健康摘要 lastSeen 为 UTC ISO 或 null（原 500 根因）",
  JSON.stringify((systemData?.health?.endpoints ?? []).map((item) => item.lastSeen)),
);

console.log(results.join("\n"));
const failed = results.filter((line) => line.startsWith("FAIL"));
if (failed.length) process.exit(1);