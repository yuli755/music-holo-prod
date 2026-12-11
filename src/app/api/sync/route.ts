import { NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { playHistory, trackPlayStats, userBgImages, userPreferences } from "@/db/schema";
import { ensureSchemaReady } from "@/lib/ensureSchema";
import { getSessionUser, hasAnyUser } from "@/lib/session";

/**
 * 云同步接口（P0 第 3 步）
 * ------------------------------------------------------------------
 * 渐进认证口径：
 * - 系统无注册用户：本地开放模式，同步整体停用（本地持久化即全部），返回 { open: true }；
 * - 首位注册用户自动成为系统管理员，并一键认领存量无主数据（见 /api/auth 注册路径）；
 * - 此后系统进入登录模式：必须登录，所有同步数据按 userId 隔离。
 *
 * 冲突合并策略（与客户端 src/lib/sync.ts 对齐）：
 * - 偏好：字段级 last-write-wins——客户端推送 patch，服务端在自身副本上逐字段覆盖；
 * - 背景图：客户端全量替换（客户端先按 id 合并本地与云端差异，再整体推送）；
 * - 播放记录：服务端权威——客户端离线队列只新增、不修改历史，推送即插入流水。
 */

/** 单条播放记录的上限，防止一次同步请求拖垮库 */
const MAX_RECORDS_PER_PUSH = 200;
/** 背景图单张 dataURL 上限（与客户端本地压缩口径一致，防巨型注入） */
const MAX_BG_IMAGE_BYTES = 4 * 1024 * 1024;

async function resolveAccess(
  request: Request
): Promise<{ userId: number; open: boolean } | { denied: NextResponse }> {
  await ensureSchemaReady().catch(() => {});
  const hasUsers = await hasAnyUser().catch(() => false);
  if (!hasUsers) return { userId: 0, open: true };
  const user = await getSessionUser(request).catch(() => null);
  if (!user) {
    return {
      denied: NextResponse.json(
        { success: false, error: "需要登录后使用云同步", code: "AUTH_REQUIRED" },
        { status: 401 }
      ),
    };
  }
  return { userId: user.id, open: false };
}

/** 读取服务端偏好副本（无记录时返回空对象） */
async function readServerSettings(userId: number): Promise<Record<string, unknown>> {
  const [row] = await db
    .select({ settings: userPreferences.settings })
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);
  return (row?.settings ?? {}) as Record<string, unknown>;
}

async function readServerBgImages(userId: number) {
  return db
    .select({
      id: userBgImages.id,
      name: userBgImages.name,
      dataUrl: userBgImages.dataUrl,
      sortOrder: userBgImages.sortOrder,
      createdAt: userBgImages.createdAt,
    })
    .from(userBgImages)
    .where(eq(userBgImages.userId, userId))
    .orderBy(userBgImages.sortOrder, userBgImages.id);
}

export async function GET(request: Request) {
  const access = await resolveAccess(request);
  if ("denied" in access) return access.denied;
  if (access.open) {
    return NextResponse.json({ success: true, open: true, data: null });
  }
  try {
    const [settings, bgImages] = await Promise.all([
      readServerSettings(access.userId),
      readServerBgImages(access.userId),
    ]);
    return NextResponse.json({
      success: true,
      open: false,
      data: { settings, bgImages },
    });
  } catch (error) {
    console.error("[Sync API Error]", error);
    return NextResponse.json({ success: false, error: "云同步读取失败，请稍后重试" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await resolveAccess(request);
  if ("denied" in access) return access.denied;
  if (access.open) {
    return NextResponse.json({ success: true, open: true, message: "开放模式，云同步未启用" });
  }
  const userId = access.userId;

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || "");

    /* ================= 偏好推送：字段级合并 ================= */
    if (action === "pushSettings") {
      const patch = (body.settings ?? {}) as Record<string, unknown>;
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
        return NextResponse.json({ success: false, error: "settings 需为对象" }, { status: 400 });
      }
      const merged = { ...(await readServerSettings(userId)), ...patch };
      await db
        .insert(userPreferences)
        .values({ userId, settings: merged, syncedAt: new Date() })
        .onConflictDoUpdate({
          target: userPreferences.userId,
          set: { settings: merged, syncedAt: new Date(), updatedAt: new Date() },
        });
      return NextResponse.json({ success: true, syncedAt: new Date().toISOString() });
    }

    /* ================= 背景图：客户端全量替换 ================= */
    if (action === "pushBgImages") {
      const raw = body.images;
      if (!Array.isArray(raw)) {
        return NextResponse.json({ success: false, error: "images 需为数组" }, { status: 400 });
      }
      const images = raw.slice(0, 50).map((item, i) => {
        const it = item as { name?: unknown; dataUrl?: unknown; sortOrder?: unknown };
        const dataUrl = String(it?.dataUrl ?? "");
        if (!dataUrl || dataUrl.length > MAX_BG_IMAGE_BYTES) {
          throw new Error(`背景图数据无效或过大（第 ${i + 1} 张）`);
        }
        return {
          userId,
          name: String(it?.name || `背景图 ${i + 1}`).slice(0, 64),
          dataUrl,
          sortOrder: Number.isFinite(Number(it?.sortOrder)) ? Number(it!.sortOrder) : i,
        };
      });
      await db.delete(userBgImages).where(eq(userBgImages.userId, userId));
      if (images.length) {
        await db.insert(userBgImages).values(images);
      }
      return NextResponse.json({ success: true, count: images.length });
    }

    if (action === "deleteBgImage") {
      const id = Number(body.id);
      if (!id) return NextResponse.json({ success: false, error: "缺少图片 ID" }, { status: 400 });
      const [row] = await db
        .select({ id: userBgImages.id })
        .from(userBgImages)
        .where(and(eq(userBgImages.id, id), eq(userBgImages.userId, userId)))
        .limit(1);
      if (!row) return NextResponse.json({ success: false, error: "图片不存在" }, { status: 404 });
      await db.delete(userBgImages).where(eq(userBgImages.id, id));
      return NextResponse.json({ success: true });
    }

    /* ================= 播放记录：离线队列批量补录 =================
     * 服务端权威：客户端离线期间的播放只入队、不本地改历史，
     * 恢复网络后按时间序批量补录（重复推送同一条由合并窗口自然吸收）。
     */
    if (action === "pushPlayRecords") {
      const raw = body.records;
      if (!Array.isArray(raw) || raw.length === 0) {
        return NextResponse.json({ success: false, error: "records 需为非空数组" }, { status: 400 });
      }
      const records = raw.slice(0, MAX_RECORDS_PER_PUSH).map((item) => {
        const it = item as { platform?: unknown; trackData?: unknown; playedAt?: unknown; playCount?: unknown };
        const trackData = it?.trackData as { id?: string | number } | null;
        const trackId = String(trackData?.id ?? "");
        if (!trackId) throw new Error("播放记录缺少曲目 ID");
        const playedAt = it?.playedAt ? new Date(String(it.playedAt)) : new Date();
        const playCount = Number.isFinite(Number(it?.playCount)) ? Number(it!.playCount) : 1;
        return {
          userId,
          platform: String(it?.platform || "netease"),
          trackData: it?.trackData ?? { id: trackId },
          playedAt: Number.isNaN(+playedAt) ? new Date() : playedAt,
          playCount: Math.max(1, Math.min(9999, playCount)),
        };
      });
      await db.insert(playHistory).values(records);
      // 累计统计同步累加（与 record_play 同口径：先累加统计，再写流水）
      for (const r of records) {
        const trackId = String((r.trackData as { id?: string | number })?.id ?? "");
        await db
          .insert(trackPlayStats)
          .values({
            userId,
            platform: r.platform,
            trackId,
            trackData: r.trackData,
            playCount: r.playCount ?? 1,
            lastPlayedAt: r.playedAt,
          })
          .onConflictDoUpdate({
            target: [trackPlayStats.userId, trackPlayStats.platform, trackPlayStats.trackId],
            set: {
              playCount: sql`${trackPlayStats.playCount} + ${r.playCount ?? 1}`,
              lastPlayedAt: r.playedAt,
              trackData: r.trackData,
            },
          })
          .catch(() => {
            /* 统计失败不影响流水补录 */
          });
      }
      return NextResponse.json({ success: true, count: records.length });
    }

    /* ================= 心跳：客户端同步完成回执 ================= */
    if (action === "markSynced") {
      await db
        .insert(userPreferences)
        .values({ userId, settings: await readServerSettings(userId), syncedAt: new Date() })
        .onConflictDoUpdate({
          target: userPreferences.userId,
          set: { syncedAt: new Date(), updatedAt: new Date() },
        });
      return NextResponse.json({ success: true, syncedAt: new Date().toISOString() });
    }

    return NextResponse.json({ success: false, error: "未知操作" }, { status: 400 });
  } catch (error) {
    console.error("[Sync API Error]", error);
    const rawMsg = error instanceof Error ? error.message : String(error);
    const friendly = /does not exist|column .* does not exist/i.test(rawMsg)
      ? "云同步服务升级中或数据库未就绪，请稍后重试"
      : "云同步操作失败，请稍后重试";
    return NextResponse.json({ success: false, error: friendly }, { status: 500 });
  }
}
