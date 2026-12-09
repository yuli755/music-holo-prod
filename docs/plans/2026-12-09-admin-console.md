# 管理控制台 Implementation Plan

> **For implementer:** 严格 TDD：先写失败测试并确认失败，再写最小实现，再跑目标测试与全量回归。

**Goal:** 为管理员提供一个独立的 `/admin` 控制台，可搜索查看全部用户、查看用户详情与资产统计，并执行禁用/启用、强制下线、直接改密、提权降权、删除等操作，全部留审计。

**Architecture:** 新增 `admin_audit_logs` 表与 `users` 状态字段；服务端 `/api/admin/*` 路由统一走管理员会话守卫与高危动作二次验证；`/admin` 独立布局做路由级守卫；策略判断抽成纯函数 `adminPolicy.ts` 便于单测。

**Tech Stack:** Next.js 16 App Router（动态路由、server components）、React 19、Drizzle ORM、PostgreSQL 16、Node Test Runner、Playwright。

---

### Task 1：数据模型与会话状态（TDD）
**Files:** `src/db/schema.ts`、`src/lib/ensureSchema.ts`、`database-migrations/db-init.sql`、`src/lib/session.ts`、`src/lib/adminPolicy.ts`
**Test:** `operations-deployment/deploy/tests/adminConsoleSchema.test.mjs`、`adminPolicy.test.mjs`

1. 先写失败测试：schema/两条 DDL 含 `status/disabled_reason/disabled_until/last_login_at/updated_at` 与 `admin_audit_logs`；策略纯函数覆盖自我保护、最后管理员保护、角色与状态前置条件。
2. 运行确认失败 → 实现 → 重跑。

### Task 2：禁用语义与登录联动（TDD）
**Files:** `src/app/api/auth/route.ts`、`src/lib/session.ts`、`src/lib/accountRecoveryStore.ts`
**Test:** `operations-deployment/deploy/tests/adminDisabledAccount.test.mjs`

1. 失败测试：禁用账号登录被拒且文案一致；过期禁用自动恢复；被禁用账号不能用恢复码/密保重置；被禁用账号会话失效。
2. 实现后重跑。

### Task 3：管理员服务端能力与 API（TDD）
**Files:** `src/lib/adminUsers.ts`、`src/app/api/admin/users/route.ts`、`src/app/api/admin/users/[id]/route.ts`、`src/app/api/admin/users/[id]/actions/route.ts`、`src/app/api/admin/audit/route.ts`
**Test:** `operations-deployment/deploy/tests/adminApi.test.mjs`

1. 失败测试：路由清单、鉴权 401/403、reauth 要求、审计写入、响应不含机密字段。
2. 实现列表/详情/动作/审计接口与守卫。

### Task 4：控制台页面与入口（TDD）
**Files:** `src/app/admin/layout.tsx`、`src/app/admin/page.tsx`、`src/app/admin/audit/page.tsx`、`src/components/admin/AdminConsole.tsx`、`src/components/admin/AdminAuditLog.tsx`、`src/components/netease/NeteaseHeader.tsx`
**Test:** `quality-verification/verify/probe-admin-console.mjs`

1. 失败浏览器探针：管理员进入控制台、搜索/筛选、打开详情、禁用/启用/强制下线/改密/提权/删除的确认流程、审计页可见、顶栏入口存在。
2. 实现页面与入口后重跑。

### Task 5：回归、部署与生产验收
**Files:** `package.json`、`operations-deployment/deploy/production-admin-console.mjs`

1. 新增测试纳入 `npm test`；跑全量回归、类型检查、ESLint、质量扫描。
2. 备份数据库与镜像 → 构建 → 只更新 app 服务。
3. 生产实测：临时账号被禁用后无法登录/找回、启用后恢复、改密与强制下线使旧会话失效、提权降权、删除级联清理、审计留痕；清理临时数据。
4. 记录验收结果与回退路径。

---

## 实施结果（2026-12-09）

### 已实现

- 独立 `/admin` 服务端布局与路由级管理员守卫；主站管理员头像菜单增加「管理控制台」入口。
- 用户列表：搜索、状态/角色筛选、分页、总数/启用/禁用/管理员汇总。
- 用户详情：账号状态、注册/最后登录时间、恢复码与密保状态、收藏/歌单/曲目/历史/累计播放统计。
- 管理动作：禁用/临时禁用、启用、强制下线、管理员直接设密码、提权/降权、生成重置链接、删除账号。
- 安全规则：自我保护、最后管理员保护、高危动作管理员密码二次验证、禁用账号无法登录/找回、所有写操作审计。
- 审计页 `/admin/audit`：展示操作者、目标账号、动作、时间和非敏感详情。
- 数据库：`users` 新增状态/禁用原因/截止时间/最后登录/更新时间；新增 `admin_audit_logs`。

### 验收结果

| 验证 | 结果 |
|---|---|
| 管理策略与 schema/API 契约测试 | 通过 |
| 全量 `npm test` | 通过 |
| TypeScript + 控制台相关 ESLint | 通过 |
| 生产管理控制台探针 | 14 项通过：进入控制台、搜索、详情、禁用、启用、找回绕过阻断、直接改密、强制下线、提权、降权、审计、删除、主站入口、零 JS 异常 |
| 生产容器 | `sha256:c8e111c06e6d2b922b8b57c5e433f99e999e9c58593d026ccec5bd02db038808`，`healthy`，宿主 `3001` |
| 数据清理 | 探针临时账号已删除；生产保留 3 个原有账号、1 个管理员 |
| 备份 | `C:\Users\Ocelo\Desktop\Demo\music-aggregator-backups\2026-12-09-admin-console\` |

### P1/P2 追加结果

- **安全暴露修复**：未登录访问 `/admin`、`/admin/audit`、`/admin/system` 现在返回 404；未登录访问所有 `/api/admin/*` 返回 401，不再把后台壳重定向到主站。
- **P1**：新增批量动作 API `/api/admin/users/batch`、安全 CSV 导出 `/api/admin/users/export`（不含密码/密保/token 字段），用户列表增加 CSV 导出按钮。
- **P2**：新增 `/admin/system` 与 `/api/admin/system` 系统面板，展示数据库健康/延迟、用户总数、音源总数/启用数、运行环境和公网注册策略；注册策略当前仍由 `DISABLE_PUBLIC_REGISTER` 环境变量控制，修改后需重启容器。
- **P2 边界**：音源管理仍复用现有音源中枢，不在系统面板重复实现；注册开关目前是安全只读展示，尚未做数据库持久化的在线切换。
- 审计记录保留账号删除后的目标用户 ID 与“已删除账号”标识，但不恢复被删除账号的机密信息。

## 安全复核与 P1/P2 结果

### 暴露性复核

未登录实测结果：

| 地址 | 状态 |
|---|---|
| `/admin` | 404 |
| `/admin/audit` | 404 |
| `/admin/system` | 404 |
| `/api/admin/users` | 401 |
| `/api/admin/audit` | 401 |
| `/api/admin/system` | 401 |

之前的 307 重定向已改为 `notFound()`。这样未授权访问既不能看到后台壳，也不会暴露后台页面可用性；API 仍返回机器可识别的 401。

### P1

- `/api/admin/users/batch`：批量执行启用/禁用/强制下线等动作，逐账号复用策略护栏与审计。
- `/api/admin/users/export`：安全 CSV 导出，只有公开账号元数据和状态，不含密码、密保答案或 token。
- 用户管理页增加 CSV 导出入口。

### P2

- `/admin/system` 与 `/api/admin/system`：数据库健康/延迟、用户数、音源数/启用数、运行环境。
- `system_settings` 表支持管理员在线切换公网注册开关，立即生效并写审计（不再只能改环境变量重启）。
- 音源管理继续复用现有音源中枢，避免 P2 重复实现同一套脚本编辑能力。

最终镜像：`sha256:6f66e41ec4817e7df7cad055faaf5dcab3d045d3e3d22d60c07723dd8784c7da`，生产容器 healthy。全量 `npm test` 通过，安全暴露测试 2/2 通过；管理员快捷入口探针与控制台 14 项探针通过。

## 入口与冗余清理复核

- 主站顶栏新增管理员可见的「管理控制台」快捷按钮，管理员不再必须打开头像菜单或手动输入 `/admin`。
- 头像菜单仍保留「管理控制台」作为辅助入口。
- 「账号与安全」移除管理员用户重置列表与管理员代重置面板，只保留个人恢复码、密保、改密、注销等个人能力。
- 公网注册状态/开关从账号安全迁移到 `/admin/system`，并改为 `system_settings` 在线持久化配置；修改立即生效并写入审计。
- 其他重复项复核：歌词/悬浮歌词/舞台配置已统一在设置中心；音源编辑继续统一在音源中枢；用户管理与审计统一在 `/admin`。

## 2026-12-09 后续修复：审计 / 系统面板 500

### 现象

`/admin/audit` 与 `/admin/system` 面板报 `Failed to execute 'json' on 'Response': Unexpected end of JSON input`，
两个接口在控制台返回 **500 且响应体为空**：

```
GET /api/admin/audit?page=1&pageSize=30  500
GET /api/admin/system                     500
```

### 根因

同一个类型误用在三处：`db.execute()` 的原始 SQL 查询**不走列的时间解码器**，
PostgreSQL 的时间字段返回的是**字符串**，代码却当成 `Date` 调用 `.toISOString()`，
于是抛 `TypeError`、返回空响应体，前端 `response.json()` 才报「Unexpected end of JSON input」：

| 位置 | 触发字段 | 报错 |
|---|---|---|
| `src/lib/adminUsers.ts` `auditLogStats()` | `min/max(created_at)` | `oldest?.toISOString is not a function` |
| `src/lib/healthEvents.ts` `healthSummary()` | `max(created_at)` | `last_seen?.toISOString is not a function` |
| `src/lib/healthEvents.ts` `healthTrend()` | `date_trunc('day', created_at)` | `day?.toISOString is not a function` |

### 修法

- 审计统计与健康摘要改用查询构建器的 `min()/max()` 列聚合，走字段自带的 UTC 解码器；
- 健康趋势让 PostgreSQL 直接用 `to_char(date_trunc(...), 'YYYY-MM-DD')` 返回日期文本，
  从根上不再产生「字符串当 Date」的隐患，并对 `percentile_cont` 的字符串返回值做 `Number()` 保护；
- 新增 `src/lib/adminResponse.ts`：后台页面统一读取 API 响应，
  空响应 / HTML 错误页 / 截断 JSON 现在显示「xx（HTTP 500）」这类可读提示，
  而不是把 JSON 解析异常抛给用户（审计页、系统面板、用户管理页三处统一接入）。

### 回归与验收

| 验证 | 结果 |
|---|---|
| `adminSummary.test.mjs`（新增，含上海时区 UTC ISO、空数据、趋势日期键） | 6/6 通过 |
| `adminResponse.test.mjs`（新增，空 500 / HTML 502 / 截断 JSON / 401、403） | 5/5 通过 |
| 全量 `npm test` | 通过 |
| TypeScript + ESLint | 通过 |
| `probe-admin-summary.mjs`（真实 3001 容器，两个接口 + 未登录 401） | 15/15 通过 |
| `probe-admin-panels.mjs`（真实浏览器渲染两页） | 8/8 通过，无失败请求、无控制台异常 |
| 生产容器 | app / postgres 均 healthy，日志零 TypeError |

实测返回：审计统计 `{"total":45,"highRisk":29,"oldest":"2026-12-09T02:59:13.031Z","newest":"2026-12-09T05:50:15.164Z"}`，
数据库健康 `{"ok":true,"latencyMs":7}`。

### 同时收口的管理员口令安全

排查中发现 `ADMIN_PASSWORD` 的内置默认值 `Admin_Holo_Music_2025!` 是**公开常量**，
且会随 `serializeDefaultConfig()` 导出的默认配置 JSON 下发到浏览器。
一旦管理员账号被误删重建，任何人都能用这个公开口令登录。一并处理：

- `src/lib/defaultConfig.ts`：清单**移除** `adminPassword` 字段（它本就不该被导出）；
- `src/lib/seedAdmin.ts`：口令只来自环境变量 `ADMIN_PASSWORD`；
  未配置时在**首次建号那一刻随机生成**强口令并打印到容器日志（只此一次）。
  同名账号已存在时依旧**绝不修改**口令（老账号不受影响）；
- `docker-compose.yml`：`ADMIN_PASSWORD=${ADMIN_PASSWORD:-}`，不再把公开默认口令注入容器；
- `.env.example`：模板不再写死公开口令，并注明「仅首次建号生效、.env 不入库」；
- 新增 `adminSeedPassword.test.mjs` 锁定上述不变式（5/5 通过）。

