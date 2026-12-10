import { randomBytes } from "node:crypto";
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
 *   - 账号名未显式配置时回退到内置默认值（admin）；
 *   - **口令永不内置**：优先用环境变量 ADMIN_PASSWORD；未配置时在首次建号
 *     那一刻随机生成一个强口令，并打印到容器日志（只此一次）。
 *     旧实现把公开默认值写死在代码里，管理员账号一旦被误删重建，
 *     任何人都能用仓库里的公开口令登录 —— 随机化从根上消除这个后门；
 *   - 若同名账号已存在，则完全不动（绝不覆盖用户自行修改过的密码）；
 *   - 若数据库尚无该管理员账号（含空库、或只有普通注册用户），则补建为超管；
 *   - 失败（例如数据库尚未就绪、表还没建好）不缓存结果，下次调用自动重试。
 */

const DEFAULT_ADMIN_USERNAME = DEFAULT_SERVER_CONFIG.adminUsername;
const DEFAULT_ADMIN_DISPLAY_NAME = DEFAULT_SERVER_CONFIG.adminDisplayName;

/**
 * 生成一次性初始口令（未配置 ADMIN_PASSWORD 时使用）。
 * 24 字节随机数 → base64url，长度约 32 位，满足账号密码强度要求。
 */
function generateInitialPassword(): string {
  return `Holo-${randomBytes(24).toString("base64url")}`;
}

/** 进行中/已完成的初始化任务；失败时会被置空以便重试 */
let seedPromise: Promise<void> | null = null;
/** 避免同一条错误日志反复刷屏 */
let lastLoggedError: string | null = null;

async function runSeed(): Promise<void> {
  // 0) 先确保表结构就绪（空库建表 / 旧库补列），否则下面的查询会直接报错
  await ensureSchemaReady();

  const username = process.env.ADMIN_USERNAME?.trim() || DEFAULT_ADMIN_USERNAME;
  const displayName = process.env.ADMIN_DISPLAY_NAME?.trim() || DEFAULT_ADMIN_DISPLAY_NAME;
  const usingBuiltinPassword = !process.env.ADMIN_PASSWORD?.trim();
  // 口令来源优先级：环境变量 > 首次建号时随机生成（永不内置公开默认值）。
  const initialSecret = process.env.ADMIN_PASSWORD?.trim() || generateInitialPassword();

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
    passwordHash: hashPassword(initialSecret),
    displayName,
    isAdmin: true,
  });

  if (anyUser) {
    console.log(`[Seed] 检测到管理员账号缺失，已补建超级管理员: ${username}`);
  } else {
    console.log(`[Seed] 首次初始化超级管理员成功: ${username}（显示名: ${displayName}）`);
  }

  if (usingBuiltinPassword) {
    // 随机口令只在建号这一刻打印一次；请立刻登录并改密。
    console.warn(
      `[Seed] 未配置 ADMIN_PASSWORD，已为 ${username} 生成随机临时口令：${initialSecret}\n` +
        `       请立刻用该口令登录并修改密码；此口令只显示这一次。`,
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
