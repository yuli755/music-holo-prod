import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { DEFAULT_SERVER_CONFIG } from "@/lib/defaultConfig";
import { ensureSchemaReady } from "@/lib/ensureSchema";
import { hashPassword } from "@/lib/session";

/**
 * 环境变量初始化超级管理员
 * ------------------------------------------------------------------
 * 触发时机：
 *   1) 容器/进程启动时（src/instrumentation.ts 的 register 钩子，首选）
 *   2) /api/auth 的 GET / POST 首次请求（兜底，兼容 serverless 等无启动钩子的环境）
 *
 * 行为约定：
 *   - 未显式配置 ADMIN_USERNAME / ADMIN_PASSWORD 时，回退到内置默认值，
 *     保证「全新容器开箱即用」，不再出现无法登录的情况；
 *   - 若同名账号已存在，则完全不动（绝不覆盖用户自行修改过的密码）；
 *   - 若数据库尚无该管理员账号（含空库、或只有普通注册用户），则补建为超管；
 *   - 失败（例如数据库尚未就绪、表还没建好）不缓存结果，下次调用自动重试。
 */

const DEFAULT_ADMIN_USERNAME = DEFAULT_SERVER_CONFIG.adminUsername;
const DEFAULT_ADMIN_PASSWORD = DEFAULT_SERVER_CONFIG.adminPassword;
const DEFAULT_ADMIN_DISPLAY_NAME = DEFAULT_SERVER_CONFIG.adminDisplayName;

/** 进行中/已完成的初始化任务；失败时会被置空以便重试 */
let seedPromise: Promise<void> | null = null;
/** 避免同一条错误日志反复刷屏 */
let lastLoggedError: string | null = null;

async function runSeed(): Promise<void> {
  // 0) 先确保表结构就绪（空库建表 / 旧库补列），否则下面的查询会直接报错
  await ensureSchemaReady();

  const username = process.env.ADMIN_USERNAME?.trim() || DEFAULT_ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD?.trim() || DEFAULT_ADMIN_PASSWORD;
  const displayName = process.env.ADMIN_DISPLAY_NAME?.trim() || DEFAULT_ADMIN_DISPLAY_NAME;
  const usingBuiltinPassword = !process.env.ADMIN_PASSWORD?.trim();

  // 1) 同名账号已存在 —— 不做任何修改（尊重用户已修改的密码）
  const [sameName] = await db
    .select({ id: users.id, isAdmin: users.isAdmin })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);

  if (sameName) {
    if (!sameName.isAdmin) {
      await db.update(users).set({ isAdmin: true }).where(eq(users.id, sameName.id));
      console.log(`[Seed] 已把既有账号 ${username} 提升为超级管理员`);
    }
    return;
  }

  // 2) 不存在则创建（空库首装 / 只注册过普通用户 / 管理员账号被误删）
  const [anyUser] = await db.select({ id: users.id }).from(users).limit(1);

  await db.insert(users).values({
    username,
    passwordHash: hashPassword(password),
    displayName,
    isAdmin: true,
  });

  if (anyUser) {
    console.log(`[Seed] 检测到管理员账号缺失，已补建超级管理员: ${username}`);
  } else {
    console.log(`[Seed] 首次初始化超级管理员成功: ${username}（显示名: ${displayName}）`);
  }

  if (usingBuiltinPassword) {
    console.warn(
      `[Seed] 当前使用内置默认密码初始化 ${username}，公网部署前请设置 ADMIN_PASSWORD 环境变量，或在设置中心修改密码。`
    );
  }
}

export async function seedAdminUserIfConfigured(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((e: unknown) => {
      // 关键：失败不缓存，允许下一次请求/启动重试（例如数据库晚于应用就绪）
      seedPromise = null;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastLoggedError) {
        lastLoggedError = msg;
        console.warn("[Seed] 管理员初始化暂未完成，稍后会自动重试：", msg);
      }
    });
  }
  return seedPromise;
}

/** 仅用于测试/诊断：重置初始化缓存，强制下次调用重新执行 */
export function resetSeedAdminCache(): void {
  seedPromise = null;
  lastLoggedError = null;
}
