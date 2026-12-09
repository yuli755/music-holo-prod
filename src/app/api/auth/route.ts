import { NextResponse } from "next/server";
import { eq, isNull } from "drizzle-orm";
import { clientKeyOf, rateLimit } from "@/lib/rateLimit";
import { db } from "@/db";
import { users, favorites, favoritePlaylists, playHistory, userPlaylists } from "@/db/schema";
import {
  clearSessionCookieHeader,
  getSessionUser,
  hasAnyUser,
  hashPassword,
  sessionCookieHeader,
  verifyPassword,
  type SessionUser,
} from "@/lib/session";

const USERNAME_RE = /^[\w\u4e00-\u9fa5-]{2,24}$/;

/** 存量数据认领：登录后把历史遗留的 user_id=null 行归属当前用户（一次性；歌单曲目经外键间接归属） */
async function claimLegacyRows(userId: number): Promise<void> {
  try {
    await db.update(playHistory).set({ userId }).where(isNull(playHistory.userId));
    await db.update(favorites).set({ userId }).where(isNull(favorites.userId));
    await db.update(favoritePlaylists).set({ userId }).where(isNull(favoritePlaylists.userId));
    await db.update(userPlaylists).set({ userId }).where(isNull(userPlaylists.userId));
  } catch {
    /* 认领失败不影响登录 */
  }
}

import { seedAdminUserIfConfigured } from "@/lib/seedAdmin";
import { evaluateUserStatus } from "@/lib/userStatus";
import { isPublicRegistrationEnabled } from "@/lib/systemSettings";
import {
  changePassword,
  createUserWithRecoveryCodes,
} from "@/lib/accountRecoveryStore";

export async function GET(request: Request) {
  try {
    await seedAdminUserIfConfigured().catch(() => {});
    const user = await getSessionUser(request);
    return NextResponse.json({ success: true, data: user, publicRegisterEnabled: await isPublicRegistrationEnabled() });
  } catch {
    return NextResponse.json({ success: true, data: null });
  }
}

export async function POST(request: Request) {
  await seedAdminUserIfConfigured().catch(() => {});
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) ?? {};
  } catch {
    /* 空 body */
  }
  const action = String(body.action || "");
  const username = String(body.username || "").trim();
  const password = String(body.password || "");

  try {
    /* ================= 注册 ================= */
    if (action === "register") {
      if (!USERNAME_RE.test(username))
        return NextResponse.json(
          { success: false, error: "用户名需为 2-24 位字母/数字/中文/连字符" },
          { status: 400 }
        );
      if (password.length < 6)
        return NextResponse.json({ success: false, error: "密码至少 6 位" }, { status: 400 });

      const existing = await hasAnyUser();
      // 开放注册模式：首个用户自动获得管理员权限 (isAdmin: true)，后续用户注册为普通用户 (isAdmin: false)
      // 可通过环境变量 DISABLE_PUBLIC_REGISTER=true 强制关闭开放注册
      const registrationEnabled = await isPublicRegistrationEnabled();
      if (!registrationEnabled) {
        const current = await getSessionUser(request);
        if (!current?.isAdmin) {
          return NextResponse.json(
            { success: false, error: "本站已关闭公开注册，新用户请联系管理员创建" },
            { status: 403 }
          );
        }
      }

      const [dupe] = await db.select({ id: users.id }).from(users).where(eq(users.username, username)).limit(1);
      if (dupe) return NextResponse.json({ success: false, error: "用户名已被占用" }, { status: 409 });

      const { row, recoveryCodes } = await createUserWithRecoveryCodes({
        username,
        passwordHash: hashPassword(password),
        displayName: String(body.displayName || username).slice(0, 24),
        isAdmin: !existing,
      });

      // 首位用户自动认领存量无主数据（歌单、历史、收藏）
      if (!existing) {
        await claimLegacyRows(row.id);
      }

      return new NextResponse(
        JSON.stringify({
          success: true,
          data: { id: row.id, username: row.username, isAdmin: row.isAdmin },
          recoveryCodes,
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            "set-cookie": sessionCookieHeader(row.id, row.tokenVersion),
          },
        }
      );
    }

    /* ================= 登录 ================= */
    if (action === "login") {
      // 防爆破：口令散列是 scrypt（每次验证都是刻意的昂贵 CPU 运算），
      // 没有限流就等于欢迎公网在线爆破 + 低成本 CPU 拒绝服务。
      // 口径：按 IP 15 分钟窗口最多 20 次；先查不占额，只有**失败**才计数，
      // 正常用户连续输错以外的成功登录不会消耗自己的额度。
      const rlKey = `auth:${clientKeyOf(request)}`;
      const pre = rateLimit(rlKey, 20, 15 * 60_000, false);
      if (!pre.ok) {
        return NextResponse.json(
          { success: false, error: "登录尝试过于频繁，请稍后再试" },
          { status: 429, headers: { "Retry-After": String(pre.retryAfter) } }
        );
      }
      const [row] = await db.select().from(users).where(eq(users.username, username)).limit(1);
      if (!row || !verifyPassword(password, row.passwordHash)) {
        rateLimit(rlKey, 20, 15 * 60_000); // 失败计数
        return NextResponse.json({ success: false, error: "用户名或密码不正确" }, { status: 401 });
      }
      // 账号状态：被禁用直接拒绝；临时禁用到期则自动恢复后放行。
      const statusDecision = evaluateUserStatus(row.status, row.disabledUntil);
      if (statusDecision.blocked) {
        return NextResponse.json(
          { success: false, error: statusDecision.reason || "账号已被禁用" },
          { status: 403 }
        );
      }
      if (statusDecision.shouldRestore) {
        await db
          .update(users)
          .set({ status: "active", disabledReason: null, disabledUntil: null, updatedAt: new Date() })
          .where(eq(users.id, row.id));
      }
      // 仅管理员可认领开放模式留下的无主数据，普通账号不能通过登录取得这些数据。
      if (row.isAdmin) await claimLegacyRows(row.id);
      await db
        .update(users)
        .set({ lastLoginAt: new Date(), updatedAt: new Date() })
        .where(eq(users.id, row.id));
      return new NextResponse(
        JSON.stringify({
          success: true,
          data: { id: row.id, username: row.username, displayName: row.displayName, isAdmin: row.isAdmin },
        }),
        { status: 200, headers: { "content-type": "application/json", "set-cookie": sessionCookieHeader(row.id, row.tokenVersion) } }
      );
    }

    /* ================= 退出 ================= */
    if (action === "logout") {
      return new NextResponse(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "content-type": "application/json", "set-cookie": clearSessionCookieHeader() },
      });
    }

    /* ================= 修改密码 ================= */
    if (action === "changePassword") {
      const current = await getSessionUser(request);
      if (!current) {
        return NextResponse.json({ success: false, error: "未登录，无法修改密码" }, { status: 401 });
      }
      const oldPassword = String(body.oldPassword || "");
      const newPassword = String(body.newPassword || "");
      if (newPassword.length < 6) {
        return NextResponse.json({ success: false, error: "新密码至少需要 6 位" }, { status: 400 });
      }
      const [row] = await db.select().from(users).where(eq(users.id, current.id)).limit(1);
      if (!row || !verifyPassword(oldPassword, row.passwordHash)) {
        return NextResponse.json({ success: false, error: "旧密码不正确" }, { status: 400 });
      }
      const newTokenVersion = await changePassword(current.id, newPassword);
      if (newTokenVersion === null) {
        return NextResponse.json({ success: false, error: "账号不存在或密码未更新" }, { status: 400 });
      }
      return new NextResponse(
        JSON.stringify({ success: true, message: "密码修改成功，其他设备已退出登录" }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            "set-cookie": sessionCookieHeader(current.id, newTokenVersion),
          },
        },
      );
    }

    /* ================= 更新头像 ================= */
    if (action === "updateAvatar") {
      const current = await getSessionUser(request);
      if (!current) {
        return NextResponse.json({ success: false, error: "未登录，无法上传头像" }, { status: 401 });
      }
      const avatar = String(body.avatar || "").trim();
      // 限制 128x128 压缩后的 base64/URL 长度在 80KB 以内，杜绝巨型注入
      if (avatar && avatar.length > 80 * 1024) {
        return NextResponse.json({ success: false, error: "头像数据过大，请重新压缩" }, { status: 400 });
      }
      await db
        .update(users)
        .set({ avatar: avatar || null })
        .where(eq(users.id, current.id));
      return NextResponse.json({ success: true, avatar: avatar || null });
    }

    /* ================= 注销账号 (彻底删除用户数据) ================= */
    if (action === "deleteAccount") {
      const current = await getSessionUser(request);
      if (!current) {
        return NextResponse.json({ success: false, error: "未登录，无法注销账号" }, { status: 401 });
      }
      const confirmPassword = String(body.password || "");
      const [row] = await db.select().from(users).where(eq(users.id, current.id)).limit(1);
      if (!row || !verifyPassword(confirmPassword, row.passwordHash)) {
        return NextResponse.json({ success: false, error: "密码确认不正确，注销未执行" }, { status: 400 });
      }
      // cascade 级联清除用户绑定的歌单、收藏、历史及账号本身
      await db.delete(users).where(eq(users.id, current.id));
      return new NextResponse(JSON.stringify({ success: true, message: "账号及个人数据已安全注销" }), {
        status: 200,
        headers: { "content-type": "application/json", "set-cookie": clearSessionCookieHeader() },
      });
    }

    return NextResponse.json({ success: false, error: "未知操作" }, { status: 400 });
  } catch (error) {
    console.error("[Auth API Error]", error);
    // 友善化错误提示：阻断原生 SQL/Drizzle/Postgres 内部错误向普通用户泄露
    let friendlyMsg = "登录认证遇到问题，请稍后重试";
    const rawMsg = error instanceof Error ? error.message : String(error);
    if (/Failed query|column .* does not exist|relation .* does not exist/i.test(rawMsg)) {
      friendlyMsg = "用户服务升级中或数据库未就绪，请联系管理员或稍后重试";
    } else if (/ECONNREFUSED|connect ETIMEDOUT/i.test(rawMsg)) {
      friendlyMsg = "无法连接认证数据库，请检查数据库服务是否开启";
    }
    return NextResponse.json(
      { success: false, error: friendlyMsg },
      { status: 500 }
    );
  }
}

export type { SessionUser };
