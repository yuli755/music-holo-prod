# 账号密码找回实施方案（恢复码 / 管理员重置 / 密保问题）

> **For implementer:** 全部任务严格 TDD：先写失败测试并确认失败，再写最小实现，再跑目标测试与全量回归。

**Goal:** 为自托管 Music Holo 提供无需邮件服务也能安全找回账号密码的三条路径：一次性恢复码、管理员 15 分钟临时重置链接、密保问题；并提供管理员 CLI 兜底。

**Architecture:** 新增统一 `password_reset_tokens` 凭证表和 `users.token_version` 会话版本列。所有找回凭证只在服务端以哈希保存，成功重置密码时事务内更新口令、核销凭证、递增会话版本，从而立即吊销旧会话。公开找回接口采用统一失败文案与限流，避免账号枚举；前端由登录弹窗承接找回流程，账号安全页负责恢复码/密保设置，管理员区负责生成临时重置链接。

**Tech Stack:** Next.js 16 Route Handler、React 19、Drizzle ORM、PostgreSQL 16、Node `crypto`（scrypt/SHA-256/HMAC）、Node Test Runner、Playwright。

**安全口径：**
- 恢复码：8 组 `XXXX-XXXX`，32 字符无歧义字母表，SHA-256 后入库；重新生成会废弃旧码。
- 管理员链接：32 字节随机 token，SHA-256 后入库，15 分钟过期且单次使用。
- 密保答案：去首尾空格、Unicode NFKC、连续空白折叠、转小写后使用 scrypt 哈希。
- 公开找回：所有无效凭证统一返回“找回信息无效或已过期”，同一 IP+用户名 10 分钟最多 5 次失败。
- 密码重置：更新口令、递增 `token_version`、核销该用户全部未用找回凭证，同一事务完成。
- 普通改密：同样递增 `token_version`，但给当前浏览器签发新会话，其他设备被吊销。

---

### Task 1：纯逻辑与安全原语（TDD）

**Files:**
- Create: `src/lib/accountRecovery.ts`
- Test: `operations-deployment/deploy/tests/accountRecovery.test.mjs`

**Steps:**
1. 写失败测试：生成 8 个唯一恢复码、格式规范化、哈希确定性、密保答案规范化、密码策略、管理员 token 过期判断。
2. 运行 `node --experimental-strip-types --no-warnings operations-deployment/deploy/tests/accountRecovery.test.mjs`，确认因模块不存在而失败。
3. 实现最小纯函数模块。
4. 重跑目标测试，确认全绿。

### Task 2：数据库结构与会话版本（TDD）

**Files:**
- Modify: `src/db/schema.ts`
- Modify: `src/lib/ensureSchema.ts`
- Modify: `database-migrations/db-init.sql`
- Modify: `src/lib/session.ts`
- Test: `operations-deployment/deploy/tests/accountRecoverySchema.test.mjs`

**Steps:**
1. 写失败测试：schema/两条 DDL 路径均含 `token_version`、`security_question`、`security_answer_hash`、`password_reset_tokens`；会话 token 携带版本且旧版本不匹配时失效。
2. 运行测试确认失败。
3. 增加 Drizzle schema、幂等 DDL 与基线 SQL；会话 token 加入 `ver` 并在读取用户时比对。
4. 重跑测试与 TypeScript 检查。

### Task 3：找回凭证存储与事务（TDD）

**Files:**
- Create: `src/lib/accountRecoveryStore.ts`
- Test: `operations-deployment/deploy/tests/accountRecoveryStore.test.mjs`（纯 SQL 契约测试）

**Steps:**
1. 写失败测试，钉住凭证类型、过期、单次使用、用户级核销和会话版本递增口径。
2. 实现存储函数：替换恢复码、创建管理员链接、查询/核销恢复码、核销管理员链接、重置密码事务。
3. 重跑测试。

### Task 4：认证与找回 API（TDD）

**Files:**
- Create: `src/app/api/auth/recovery/route.ts`
- Create: `src/app/api/auth/admin/route.ts`
- Modify: `src/app/api/auth/route.ts`
- Test: `operations-deployment/deploy/tests/accountRecoveryApi.test.mjs`（源码契约测试）

**Steps:**
1. 写失败测试，钉住：GET 需登录；重新生成恢复码/设置密保需当前密码；公开重置统一错误文案与限流；管理员列表和生成链接需管理员会话；成功重置返回清除会话 Cookie。
2. 实现 Route Handlers。
3. 重跑测试与类型检查。

### Task 5：CLI 管理员兜底（TDD）

**Files:**
- Create: `scripts/reset-admin.mjs`
- Modify: `Dockerfile`
- Modify: `package.json`
- Test: `operations-deployment/deploy/tests/resetAdminCli.test.mjs`

**Steps:**
1. 写失败测试：只允许管理员账号；新密码至少 8 位；更新 `password_hash`、递增 `token_version`；无明文密码出现在输出。
2. 实现独立 MJS（直接使用 `pg` + `crypto`，不依赖 Next 构建产物）。
3. Dockerfile 将脚本复制进 runner；package.json 增加 `reset:admin`。
4. 重跑测试。

### Task 6：前端找回与账号安全（TDD）

**Files:**
- Modify: `src/components/netease/AuthModal.tsx`
- Modify: `src/components/features/ViewPages.tsx`
- Modify: `src/app/page.tsx`
- Create: `src/components/features/AccountRecoveryPanel.tsx`
- Test: `quality-verification/verify/probe-account-recovery.mjs`

**Steps:**
1. 写浏览器失败探针：登录弹窗可切换恢复码/密保/管理员链接三种方式；URL 中 `passwordReset` 自动打开新密码表单；注册后一次性展示恢复码；账号安全页可重新生成恢复码与设置密保；管理员可生成链接。
2. 实现组件与接线。
3. 运行浏览器探针与 TypeScript/ESLint。

### Task 7：回归、部署与生产验收

**Files:**
- Modify: `package.json`（测试入口）
- Create: `operations-deployment/deploy/production-account-recovery.mjs`
- Create: `quality-verification/verify/probe-account-recovery.mjs`

**Steps:**
1. 将新增测试纳入 `npm test`，跑全量回归、类型检查、质量检查。
2. 备份生产数据库并记录旧镜像。
3. 构建镜像，只更新 app 服务；确认数据库端口仍仅绑定 `127.0.0.1`。
4. 用临时账号在 3001 实测：注册→生成恢复码→恢复码重置→登录→密保重置→管理员链接重置→旧会话失效→清理临时账号。
5. 记录验收结果与回退路径。

> 工作区已包含上一轮尚未提交的生产修复。为避免把无关改动混入提交，本轮先保留工作区改动、不自动创建 Git 提交；测试与验收记录仍完整落盘。

---

## 实施结果（2026-12-08）

### 已实现

| 方案 | 实现 | 入口 |
|---|---|---|
| 1 · 一次性恢复码 | 注册时原子生成 8 组 `XXXX-XXXX`；仅存 SHA-256 摘要；重新生成废弃旧码；重置后自动核销 | 登录弹窗「找回 → 恢复码」；设置中心「账号与安全 → 恢复码」 |
| 2 · 管理员临时重置链接 | 管理员会话可为任意用户生成 15 分钟单次链接；链接 token 仅存摘要 | 设置中心「账号与安全 → 管理员代重置」 |
| 2 · CLI 兜底 | `scripts/reset-admin.mjs`：只允许 `is_admin=true`，scrypt 新哈希，递增会话版本，核销找回凭证 | `docker exec -e NEW_PASSWORD=... music-aggregator-app node scripts/reset-admin.mjs admin` |
| 4 · 密保问题 | 预置 6 题 + 自定义；答案 NFKC/空白/小写规范化后 scrypt 哈希；公开接口统一失败文案防枚举 | 登录弹窗「找回 → 密保答案」；设置中心「密保问题」 |

### 安全实现要点

- `users.token_version`：密码重置/改密后递增；会话 token 携带 `ver`，版本不匹配立即失效（旧 Cookie 需重新登录一次）。
- `password_reset_tokens`：仅保存 SHA-256 摘要；`recovery_code` 长期有效至使用，`admin_link` 15 分钟过期；成功重置时事务内核销该用户全部未用凭证。
- 公开找回：同一 IP+账号 10 分钟最多 5 次；无效账号/无效凭证/过期凭证统一返回「找回信息无效或已过期，请检查后重试」。
- 重新生成恢复码与设置密保均要求输入当前密码；管理员接口仅接受管理员会话（普通账号 403）。
- 管理员临时链接 token 在打开页面后立即从地址栏移除，仅保存在内存中。

### 验收结果

| 验证 | 结果 |
|---|---|
| 新增自动化用例 | 26 项（恢复码原语 7 / 结构与会话 4 / 存储契约 5 / API 契约 6 / CLI 5，含在 `npm test`） |
| 完整回归 `npm test` | 通过（含深色模式基线修复） |
| TypeScript + 相关文件 ESLint | 通过 |
| 生产真实链路（临时账号） | 8/8 通过：注册返回恢复码、重新生成、恢复码重置与防重放、旧会话失效、密保重置、管理员 CLI、临时链接单次使用、普通账号 403、CLI 拒绝普通用户 |
| 生产浏览器探针 | 8/8 通过：账号安全入口、恢复码生成、密保保存、管理员链接、恢复码重置、注册后展示恢复码、临时链接自动打开、零 JS 异常 |
| 最终生产镜像 | sha256:163c18cc925300a2360205bcf638752f8f81bf50fae31bf293d39308c3d25fff（healthy，3001） |
| 生产 API 冒烟 | 26/26 通过 |
| 数据清理 | 临时账号与找回凭证已删除；管理员原密码哈希已恢复；`token_version` 保持递增以吊销测试期间会话 |
| 备份 | `C:\Users\Ocelo\Desktop\Demo\music-aggregator-backups\2026-12-08-account-recovery\`（数据库 663894B、旧镜像 sha256、用户清单） |

### 已知边界

- 恢复码与密保问题是**新增能力**：升级前已存在的账号（包含 `admin`）没有恢复码，需登录后在「账号与安全」首次生成；忘记密码时用 CLI 或管理员链接。
- 密保问题属于弱凭证，仅作为恢复码/管理员链接之外的补充手段；公开接口已统一失败文案并限流。
- 部署升级后旧会话 Cookie 因缺少 `ver` 失效，用户需重新登录一次（管理员密码本身未改变）。
