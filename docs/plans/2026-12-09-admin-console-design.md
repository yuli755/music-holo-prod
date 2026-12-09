# 管理控制台（客户/用户管理系统）设计

日期：2026-12-09。形态已确认：**独立 `/admin` 控制台**（用户已批准 A 方案与 P0 全量范围）。

## 1. 目标与现状

当前管理员能力散落在三处：设置中心「开放公网注册」开关、账号安全里的「管理员代重置」（仅生成链接）、音源中枢的 `ADMIN_TOKEN`。`/api/auth/admin` 仅能列用户与生成重置链接；`users` 表没有状态、最后登录、审计字段。缺少搜索/筛选、用户详情、禁用/启用、强制下线、管理员直接设密码、提权/降权、删除与操作审计。

## 2. 架构

- **独立路由与布局**：`/admin`（用户管理）、`/admin/audit`（操作审计）。服务端路由级守卫：非管理员会话直接 `redirect("/")`，不依赖前端隐藏。
- **权限模型**：复用现有 HttpOnly 会话 Cookie + `users.is_admin`。高危动作（删除/提权/降权/直接改密）额外要求 `reauthPassword` 二次验证当前管理员密码。
- **会话失效**：复用 `users.token_version`——任何禁用/改密/降权/强制下线都会递增版本，使目标账号既有会话立即失效。

## 3. 数据模型（幂等迁移）

`users` 增补：

| 列 | 类型 | 说明 |
|---|---|---|
| `status` | text NOT NULL DEFAULT 'active' | `active` / `disabled` |
| `disabled_reason` | text | 禁用原因 |
| `disabled_until` | timestamp | 可空，到期自动恢复 |
| `last_login_at` | timestamp | 最后登录时间 |
| `updated_at` | timestamp DEFAULT now() | 最后变更时间 |

新增 `admin_audit_logs`：

| 列 | 说明 |
|---|---|
| `id` | serial 主键 |
| `admin_user_id` | 操作者 FK users(id) ON DELETE SET NULL |
| `action` | 动作标识（user.disable / user.enable / user.set_password / user.force_logout / user.promote / user.demote / user.delete / user.reset_link） |
| `target_user_id` | 目标用户 id（可空，删除后保留痕迹） |
| `detail` | jsonb（仅非敏感元数据，如原因、是否临时封禁） |
| `created_at` | 时间 |

审计表**不存**任何密码、恢复码或哈希。

## 4. API

```
GET  /api/admin/users?search=&status=&role=&page=&pageSize=   列表 + 分页 + 汇总
GET  /api/admin/users/:id                                     详情 + 资产统计
POST /api/admin/users/:id/actions                              动作分发
GET  /api/admin/audit?page=                                    审计日志
```

动作语义：

| action | 行为 | 需要 reauth |
|---|---|---|
| `setPassword` | 管理员直接设定新密码（scrypt），递增 token_version，核销全部找回凭证 | 是 |
| `disable` | status=disabled，记录原因与可选截止时间，递增 token_version（强制下线） | 否 |
| `enable` | status=active，清空原因与截止时间 | 否 |
| `forceLogout` | 仅递增 token_version，强制所有设备下线 | 否 |
| `promote` / `demote` | is_admin 升降级；降级递增 token_version | 是（降级） |
| `delete` | 删除账号，级联清理收藏/歌单/历史/统计/找回凭证 | 是 |
| `createResetLink` | 复用既有 15 分钟临时链接能力 | 否 |

响应与列表**绝不包含** `password_hash`、`security_answer_hash`、`token_hash`。

## 5. 禁用语义

- 登录接口：`status=disabled` 且 `disabled_until` 未到期 → 403「账号已被禁用」；已到期 → 自动恢复为 active 并允许登录。
- 会话校验：`getSessionUser` 对非 active 账号返回 null。
- 找回接口：被禁用账号不能使用恢复码/密保/管理员链接重置（否则禁用形同虚设）。

## 6. 安全护栏（硬规则）

1. 管理员不能禁用、降权、删除**自己**。
2. **最后一个可用管理员**不能被禁用、降权、删除。
3. 高危动作需 `reauthPassword` 二次验证。
4. 所有写操作写审计日志。
5. 控制台列表与详情不泄露机密字段。

## 7. 界面

- `/admin` 独立布局：左侧模块导航（用户管理 / 操作审计），顶部显示当前管理员与「返回主站」。
- 用户管理：工具栏（搜索 / 状态筛选 / 角色筛选 / 刷新）→ 表格（用户名、昵称、角色、状态、注册时间、最后登录、恢复能力、操作）→ 分页。
- 用户详情抽屉：基本信息 + 资产统计（收藏/歌单/曲目/历史/累计播放）+ 找回能力状态 + 操作区。
- 危险操作确认弹窗：红色、需输入确认词或当前管理员密码。
- 入口：顶栏头像菜单内管理员可见「管理控制台」。

## 8. 分期

- **P0（本次）**：列表 / 详情 / 禁用启用 / 强制下线 / 直接改密 / 提权降权 / 删除 / 审计 / 入口。
- **P1**：批量操作、CSV 导出、密码与封禁策略可视化。
- **P2**：系统面板（注册开关、音源管理、数据库与磁盘体检），把散落开关收进控制台。
