# Music Holo · 聚合音乐播放器

对标网易云音乐交互的全栈聚合音乐应用：多平台搜索、LX 自定义音源、歌词/评论、歌单与收藏、身份校验防错播、3D 可视化。

> **工作区导航**：先看 [`工作区总览.md`](工作区总览.md)，再看 [`docs/项目文件地图.md`](docs/项目文件地图.md)。
>
> **文档索引**：`docs/项目文件地图.md`（每个文件干什么）· `docs/生产上线前诊断核查汇总.md`（上线证据链）· `docs/项目经验总结与反思.md`（收官复盘）·
> `docs/参照-网易云与QQ音乐UI设计借鉴清单.md`（设计决策史）· `docs/安卓APK安装说明.md`（含 PWA 备选附录）·
> `docs/跨端工程边界与能力矩阵.md`（Web/Android/iOS/Windows 边界）· `docs/iOS开发环境准备与真机验收清单.md`（Mac/Xcode/iPhone 操作）· `verify/README.md`（验收探针清单与跑法）

## 技术栈

- **框架**：Next.js 16（App Router + Turbopack）· React 19 · TypeScript 5.9
- **样式**：Tailwind CSS 4 · lucide-react · three.js（3D 可视化）
- **数据**：PostgreSQL + drizzle-orm（迁移管理）· pg 8
- **运行时**：Node.js 20+ · pnpm

## 快速开始

```bash
pnpm install

# 1. 配置环境变量（.env.local）
#    DATABASE_URL=postgresql://用户:密码@主机:5432/music_holo
#    ADMIN_TOKEN=（可选：公网部署时必须设置，用于音源管理接口鉴权）

# 2. 建表（迁移）
node node_modules/drizzle-kit/bin.cjs migrate

# 3. 启动
pnpm dev        # 开发：http://localhost:3000
pnpm build && pnpm start   # 生产
```

## 环境变量

| 变量 | 必填 | 说明 |
|---|---|---|
| `DATABASE_URL` | ✅ | PostgreSQL 连接串（本应用应使用**独立数据库**） |
| `ADMIN_TOKEN` | 公网选填 | 音源管理写接口管理员令牌；若已创建管理员账号亦可使用账号管理 |
| `AUTH_SECRET` | 生产建议 | 会话签名密钥；未配置时从 DATABASE_URL 自动派生，生产建议显式配置强随机值 |

## 账号与多用户安全模型

- **渐进认证**：系统无注册用户时为本地开放模式；首位注册用户自动成为**系统管理员**并一键认领存量无主数据。
- **账号隔离**：一旦存在注册用户，个人收藏、自建歌单、收藏歌单、播放历史全部基于 `user_id` 物理隔离，未登录请求严格返回 401。
- **音源安全**：LX 音源脚本在服务端 `node:vm` 中执行（**vm 不是安全边界**），写接口需持管理员会话或 `ADMIN_TOKEN`。
- `/api/music/proxy`：SSRF 逐跳防护 + IP 滑动窗口限流（60 次/分钟）。
- `/api/img`：图床域名白名单。
- 曲目身份校验：ID↔标题、体积↔时长双重验证，音源返回错链时自动换源而非错播。

## 数据库迁移

```bash
node node_modules/drizzle-kit/bin.cjs generate   # 由 schema 生成迁移 SQL（database-migrations/drizzle/ 目录）
node node_modules/drizzle-kit/bin.cjs migrate    # 应用迁移（自动记录台账）
```

> 现仓库只有一份**幂等基线** `drizzle/0000_baseline.sql`（squash 自原 0000~0002 三级链；
> 旧链存在 `users.avatar` 缺失且非幂等的缺陷，已废弃）。全部语句均为
> `IF NOT EXISTS`，它同时是 compose 里 DB 卷 initdb 的挂载脚本（原 `docker/init.sql`
> 是同一份 DDL 的第二份手抄，已删除收敛）；`src/lib/ensureSchema.ts` 保留为旧卷运行时自愈。
> 空库、initdb 后、已建表旧库上跑 migrate 都不会报错。
> 改了 `schema.ts` 后 `generate` 出增量，请保持同样的幂等写法再提交（生成器只产非幂等 SQL）。
> 回归验证：`node verify/baseline-verify.mjs`（三场景：空库 / initdb 后 / 双跑）。

## 部署上线清单

1. **安全**：设置强随机 `ADMIN_TOKEN`；使用独立数据库账号（最小权限）；全站 HTTPS
2. **数据**：独立 PostgreSQL 实例；`DATABASE_URL` 从环境注入；首次部署执行 `drizzle-kit migrate`
3. **工程**：`git init` 并提交（`.gitignore` 已排除 `.env.local`）
4. **形态**：
   - Vercel：直接导入仓库，配置环境变量即可（注意 serverless 冷启动）
   - VPS/Docker：`pnpm build && pnpm start`（或加 `output: "standalone"`）+ Nginx 反代 + systemd/pm2 守护
5. **探活**：`GET /api/health` 返回 `{"ok":true}` 即数据库连通

## 目录结构

```
shared-web-app/src/app/            # 页面与 API 路由
shared-web-app/src/components/     # UI 组件
shared-web-app/src/hooks/          # 播放、目录、收藏等 Hooks
shared-web-app/src/lib/            # services / adapters / LX 运行时 / 平台与错误隔离
shared-web-app/src/db/             # drizzle schema
database-migrations/drizzle/       # 幂等基线迁移
operations-deployment/deploy/tests/ # 纯函数单测（npm test）
quality-verification/verify/       # 可复跑验收探针
project-documentation/docs/        # 架构、部署、排障和跨端文档
platform-android/android/          # Capacitor Android 工程与 Android 原生能力
tools-windows/scripts/android/     # Android 构建、ADB、闪退日志
tools-windows/scripts/windows/     # Windows 局域网、防火墙
tools-windows/scripts/build-web.bat # Web 构建预检
# platform-ios/ios/                 # 未来由 npx cap add ios 创建（需要 Mac + Xcode）
```
