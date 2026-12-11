import { NextResponse } from "next/server";
import { and, asc, desc, eq, gt, gte, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  favorites,
  favoritePlaylists,
  playHistory,
  playlistTracks,
  trackPlayStats,
  userPlaylists,
} from "@/db/schema";
import { getSessionUser, hasAnyUser, type SessionUser } from "@/lib/session";

/**
 * 播放历史保留策略：90 天。
 * 懒触发清理——挂在 record_play 写路径上（每小时至多执行一次，失败静默，不阻塞播放记录），
 * 无需外部 cron；单实例部署下进程内时间戳即可正确限频。
 */
const HISTORY_RETENTION_DAYS = 90;
let lastHistoryPruneAt = 0;

/**
 * 流水合并窗口：同一首歌在 N 分钟内被反复播放（单曲循环 / 手动重播 / 拖动进度条）
 * 不再新增流水行，而是累加 play_history.play_count。
 * 目的：让「最近播放」列表的密度反映「听了多少首不同的歌」，而不是被一首歌刷满。
 * 累计总次数由 track_play_stats 单独维护，不受本窗口影响。
 */
const HISTORY_MERGE_WINDOW_MINUTES = 30;

/** 分页参数上限（防单个请求拖垮数据库） */
const PAGE_SIZE_DEFAULT = 50;
const PAGE_SIZE_MAX = 200;
/** 「最多播放」聚合返回条数上限 */
const STATS_LIMIT_MAX = 500;

function pruneHistorySoon(): void {
  const now = Date.now();
  if (now - lastHistoryPruneAt < 60 * 60 * 1000) return;
  lastHistoryPruneAt = now;
  const cutoff = new Date(now - HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  // 只清流水，不动 track_play_stats —— 累计次数必须跨保留期存活
  void db
    .delete(playHistory)
    .where(lt(playHistory.playedAt, cutoff))
    .catch(() => {});
}

/** 解析分页参数：page 从 1 开始；pageSize 默认 50、上限 200 */
function readPaging(url: URL): { page: number; pageSize: number; offset: number } {
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const pageSize = Math.min(
    PAGE_SIZE_MAX,
    Math.max(1, Number(url.searchParams.get("pageSize")) || PAGE_SIZE_DEFAULT)
  );
  return { page, pageSize, offset: (page - 1) * pageSize };
}

/** 统计口径：开放模式看 null 行；登录模式看本人行（管理员额外并入未认领存量行） */
function ownerScope(
  column: typeof trackPlayStats.userId | typeof playHistory.userId,
  open: boolean,
  user: SessionUser | null
): SQL {
  if (open) return isNull(column) as SQL;
  return (user!.isAdmin ? or(eq(column, user!.id), isNull(column)) : eq(column, user!.id)) as SQL;
}

/* ===================== 统计窗口与「同一首歌」身份 ===================== */

/** 统计窗口：最近一周 / 最近一月（默认一周） */
export type HistoryWindowKey = "week" | "month";

function readWindow(url: URL): HistoryWindowKey {
  return url.searchParams.get("window") === "month" ? "month" : "week";
}

function windowStart(key: HistoryWindowKey): Date {
  const days = key === "month" ? 30 : 7;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

const normalizePart = (s: unknown) => String(s ?? "").toLowerCase().replace(/\s+/g, "");

/**
 * 「同一首歌」的身份键：歌名 + 歌手。
 * ------------------------------------------------------------------
 * 为什么不带平台 / 曲目 ID：
 *   同一首歌在不同平台的曲目 ID 天然不同，一旦把 ID 计入身份，同一首歌从不同
 *   渠道（网易 / QQ / 酷狗）播放就会各算一首，排行榜与最近播放都会出现重复条目。
 *   用户要的是「不区分渠道来源」，因此这里以歌名 + 歌手作为唯一身份；
 *   平台与 ID 仍然完整保存在 track_data 里，只是不参与去重。
 */
function songIdentity(trackData: unknown): string {
  const t = trackData as {
    name?: string;
    artist?: string;
    artists?: Array<{ name?: string }>;
  } | null;
  if (!t) return "unknown";
  const name = normalizePart(t.name);
  const artist = Array.isArray(t.artists)
    ? normalizePart(t.artists.map((a) => a?.name).filter(Boolean).join("/"))
    : normalizePart(t.artist);
  return `${name}|${artist}`;
}

/**
 * 用户隔离模型（渐进启用）：
 * - 系统还没有任何注册用户：开放模式，userId=null，全部数据共享（本地单用户零配置体验不变）
 * - 一旦存在注册用户：必须登录；未登录返回 401（前端引导到登录页）
 */
async function resolveAccess(
  request: Request
): Promise<{ user: SessionUser | null; open: boolean } | { denied: NextResponse }> {
  const hasUsers = await hasAnyUser();
  if (!hasUsers) return { user: null, open: true };
  const user = await getSessionUser(request);
  if (!user) {
    return {
      denied: NextResponse.json(
        { success: false, error: "需要登录后使用", code: "AUTH_REQUIRED" },
        { status: 401 }
      ),
    };
  }
  return { user, open: false };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const type = url.searchParams.get("type") || "history";
  const access = await resolveAccess(request);
  if ("denied" in access) return access.denied;
  const { user, open } = access;
  // 开放模式读取 null 行；登录模式读取本人行（管理员额外可见未认领的存量行）
  const owner = open
    ? isNull(playHistory.userId)
    : user!.isAdmin
      ? or(eq(playHistory.userId, user!.id), isNull(playHistory.userId))!
      : eq(playHistory.userId, user!.id);

  try {
    if (type === "favorites") {
      const rows = await db
        .select()
        .from(favorites)
        .where(open ? isNull(favorites.userId) : eq(favorites.userId, user!.id))
        .orderBy(desc(favorites.createdAt));
      return NextResponse.json({ success: true, data: rows });
    }
    if (type === "favoritePlaylists") {
      const rows = await db
        .select()
        .from(favoritePlaylists)
        .where(open ? isNull(favoritePlaylists.userId) : eq(favoritePlaylists.userId, user!.id))
        .orderBy(desc(favoritePlaylists.createdAt));
      return NextResponse.json({ success: true, data: rows });
    }
    if (type === "playlists") {
      const rows = await db
        .select()
        .from(userPlaylists)
        .where(open ? isNull(userPlaylists.userId) : eq(userPlaylists.userId, user!.id))
        .orderBy(desc(userPlaylists.createdAt));
      // 附带每个歌单的曲目数
      const withCounts = await Promise.all(
        rows.map(async (pl) => {
          const tracks = await db
            .select()
            .from(playlistTracks)
            .where(eq(playlistTracks.playlistId, pl.id));
          const first = tracks[0]?.trackData as { picUrl?: string } | undefined;
          return { ...pl, trackCount: tracks.length, cover: first?.picUrl ?? null };
        })
      );
      return NextResponse.json({ success: true, data: withCounts });
    }

    const playlistId = Number(url.searchParams.get("playlistId") || 0);
    if (type === "playlistDetail" && playlistId) {
      const [pl] = await db.select().from(userPlaylists).where(eq(userPlaylists.id, playlistId)).limit(1);
      if (!pl) return NextResponse.json({ success: false, error: "歌单不存在" }, { status: 404 });
      // 隔离：非本人歌单不可读（开放模式下 null 归属可读）
      if (!open && pl.userId !== user!.id) {
        return NextResponse.json({ success: false, error: "歌单不存在" }, { status: 404 });
      }
      const tracks = await db
        .select()
        .from(playlistTracks)
        .where(eq(playlistTracks.playlistId, playlistId))
        .orderBy(playlistTracks.id);
      return NextResponse.json({
        success: true,
        data: { ...pl, tracks: tracks.map((t) => t.trackData), trackCount: tracks.length },
      });
    }
    /* ================= 播放历史 / 听歌排行 =================
     * 两者共用同一套统计口径：
     *   - 只统计窗口内（?window=week 最近一周 / ?window=month 最近一月）的记录；
     *   - 跨音源、跨平台按「歌名 + 歌手」合并为同一首歌，不区分渠道来源；
     *   - 同一首歌只占一条，不会重复展示。
     * mode=recent（默认）：最近播放时间线，按该曲目在窗口内的最后一次播放倒序 + 分页；
     * mode=top：听歌排行，按窗口内累计播放次数倒序。
     */
    if (type === "history" || type === "historyStats") {
      const mode = type === "historyStats" ? "top" : url.searchParams.get("mode") === "top" ? "top" : "recent";
      const { page, pageSize, offset } = readPaging(url);
      const windowKey = readWindow(url);
      const since = windowStart(windowKey);

      // 窗口内流水一次性取回后在应用层合并：
      // 「同一首歌」的判定依赖歌名 + 歌手（jsonb 内字段），放到 SQL 里聚合可读性与可维护性都更差，
      // 而个人库的窗口流水量级很小（一周/一月的播放条数），应用层合并完全够用。
      const windowRows = await db
        .select()
        .from(playHistory)
        .where(and(owner, gte(playHistory.playedAt, since)))
        .orderBy(desc(playHistory.playedAt));

      const merged = new Map<
        string,
        { trackData: unknown; playCount: number; playedAt: Date }
      >();
      for (const row of windowRows) {
        const key = songIdentity(row.trackData);
        const exist = merged.get(key);
        if (exist) {
          exist.playCount += row.playCount ?? 1;
          // 保留窗口内更晚的一次播放信息（时间线按它排序）
          if (row.playedAt > exist.playedAt) exist.playedAt = row.playedAt;
        } else {
          merged.set(key, {
            trackData: row.trackData,
            playCount: row.playCount ?? 1,
            playedAt: row.playedAt,
          });
        }
      }

      const all = [...merged.values()];
      const totalPlays = all.reduce((sum, item) => sum + item.playCount, 0);

      if (mode === "top") {
        const limit = Math.min(STATS_LIMIT_MAX, Number(url.searchParams.get("limit")) || PAGE_SIZE_DEFAULT);
        const ranked = [...all]
          .sort((a, b) => b.playCount - a.playCount || +b.playedAt - +a.playedAt)
          .slice(0, limit)
          .map((item) => ({ trackData: item.trackData, playCount: item.playCount, playedAt: item.playedAt }));
        return NextResponse.json({
          success: true,
          mode: "top",
          window: windowKey,
          data: ranked,
          page: 1,
          pageSize: limit,
          total: all.length,
          totalPages: 1,
          totalPlays,
        });
      }

      const total = all.length;
      const paged = all
        .sort((a, b) => +b.playedAt - +a.playedAt)
        .slice(offset, offset + pageSize)
        .map((item) => ({ trackData: item.trackData, playCount: item.playCount, playedAt: item.playedAt }));

      return NextResponse.json({
        success: true,
        mode: "recent",
        window: windowKey,
        data: paged,
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        totalPlays,
      });
    }

    const rows = await db
      .select()
      .from(playHistory)
      .where(owner)
      .orderBy(desc(playHistory.playedAt))
      .limit(PAGE_SIZE_DEFAULT);
    return NextResponse.json({ success: true, data: rows });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "查询失败" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const access = await resolveAccess(request);
  if ("denied" in access) return access.denied;
  const { user, open } = access;
  const uid = user?.id ?? null;
  const requireOwnedPlaylist = async (pid: number) => {
    const [pl] = await db.select().from(userPlaylists).where(eq(userPlaylists.id, pid)).limit(1);
    if (!pl) return null;
    if (!open && pl.userId !== uid && !user?.isAdmin) return null;
    return pl;
  };

  try {
    const body = await request.json();
    const { action } = body ?? {};

    if (action === "record_play") {
      pruneHistorySoon();
      const platform = String(body.platform || "netease");
      const trackData = body.trackData as { id?: string | number } | undefined;
      const trackId = String(trackData?.id ?? body.trackId ?? "");
      if (!trackId) {
        return NextResponse.json({ success: false, error: "缺少曲目 ID" }, { status: 400 });
      }

      // 1) 累计次数（跨 90 天保留期，先累加再写流水，避免流水写失败导致统计丢失）
      //    个人 pg 的 PreparedStatement 不支持 null 值参数，故开放模式（uid 为 null）走独立分支
      const statOwner = uid == null
        ? and(isNull(trackPlayStats.userId), eq(trackPlayStats.platform, platform), eq(trackPlayStats.trackId, trackId))!
        : and(eq(trackPlayStats.userId, uid), eq(trackPlayStats.platform, platform), eq(trackPlayStats.trackId, trackId))!;
      try {
        if (uid == null) {
          // ON CONFLICT 对「含 NULL 的唯一索引」无法命中，改成先查后写
          const [existStat] = await db
            .select({ id: trackPlayStats.id })
            .from(trackPlayStats)
            .where(statOwner)
            .limit(1);
          if (existStat) {
            await db
              .update(trackPlayStats)
              .set({
                playCount: sql`${trackPlayStats.playCount} + 1`,
                lastPlayedAt: new Date(),
                trackData,
              })
              .where(eq(trackPlayStats.id, existStat.id));
          } else {
            await db.insert(trackPlayStats).values({
              userId: null,
              platform,
              trackId,
              trackData,
              playCount: 1,
              lastPlayedAt: new Date(),
            });
          }
        } else {
          await db
            .insert(trackPlayStats)
            .values({
              userId: uid,
              platform,
              trackId,
              trackData,
              playCount: 1,
              lastPlayedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [trackPlayStats.userId, trackPlayStats.platform, trackPlayStats.trackId],
              set: {
                playCount: sql`${trackPlayStats.playCount} + 1`,
                lastPlayedAt: new Date(),
                trackData,
              },
            });
        }
      } catch {
        // 统计失败不影响播放记录本身
      }

      // 2) 流水：同一首歌在合并窗口内重复播放只累加计数，不新增行（否则列表会被一首歌刷满）
      const mergeSince = new Date(Date.now() - HISTORY_MERGE_WINDOW_MINUTES * 60 * 1000);
      const [recent] = await db
        .select({ id: playHistory.id })
        .from(playHistory)
        .where(
          and(
            ownerScope(playHistory.userId, open, user),
            eq(playHistory.platform, platform),
            sql`${playHistory.trackData}->>'id' = ${trackId}`,
            gt(playHistory.playedAt, mergeSince)
          )
        )
        .orderBy(desc(playHistory.playedAt))
        .limit(1);

      if (recent) {
        const [row] = await db
          .update(playHistory)
          .set({
            playCount: sql`${playHistory.playCount} + 1`,
            playedAt: new Date(),
            trackData,
          })
          .where(eq(playHistory.id, recent.id))
          .returning();
        return NextResponse.json({ success: true, data: row, merged: true });
      }

      const [row] = await db
        .insert(playHistory)
        .values({ userId: uid, platform, trackData, playCount: 1 })
        .returning();
      return NextResponse.json({ success: true, data: row, merged: false });
    }

    if (action === "toggle_favorite") {
      const platform = String(body.platform);
      const trackId = String(body.trackId);
      const scope = open
        ? and(isNull(favorites.userId), eq(favorites.platform, platform), eq(favorites.trackId, trackId))
        : and(eq(favorites.userId, uid!), eq(favorites.platform, platform), eq(favorites.trackId, trackId));
      const [exists] = await db.select({ id: favorites.id }).from(favorites).where(scope).limit(1);
      if (exists) {
        await db.delete(favorites).where(eq(favorites.id, exists.id));
        return NextResponse.json({ success: true, favorited: false });
      }
      await db.insert(favorites).values({ userId: uid, platform, trackId, trackData: body.trackData });
      return NextResponse.json({ success: true, favorited: true });
    }

    if (action === "toggle_favorite_playlist") {
      const platform = String(body.platform || "netease");
      const sourceId = String(body.sourceId || "");
      if (!sourceId || !body.name) {
        return NextResponse.json({ success: false, error: "缺少歌单信息" }, { status: 400 });
      }
      const scope = open
        ? and(isNull(favoritePlaylists.userId), eq(favoritePlaylists.platform, platform), eq(favoritePlaylists.sourceId, sourceId))
        : and(eq(favoritePlaylists.userId, uid!), eq(favoritePlaylists.platform, platform), eq(favoritePlaylists.sourceId, sourceId));
      const [exists] = await db.select({ id: favoritePlaylists.id }).from(favoritePlaylists).where(scope).limit(1);
      if (exists) {
        await db.delete(favoritePlaylists).where(eq(favoritePlaylists.id, exists.id));
        return NextResponse.json({ success: true, favorited: false });
      }
      await db.insert(favoritePlaylists).values({
        userId: uid,
        platform,
        sourceId,
        name: String(body.name),
        cover: body.cover ? String(body.cover) : null,
        description: body.description ? String(body.description) : null,
        updateFreq: body.updateFreq ? String(body.updateFreq) : null,
      });
      return NextResponse.json({ success: true, favorited: true });
    }

    if (action === "remove_history") {
      // 批量删除历史记录（多选删除）：按平台 + 曲目原生 ID 定位流水行。
      // 传空数组视为无操作，避免误清空。
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length) {
        return NextResponse.json({ success: false, error: "缺少待删除的曲目" }, { status: 400 });
      }
      const removed = [];
      for (const item of items) {
        const platform = String(item.platformId || item.platform || "");
        const trackId = String(item.id || item.trackId || "");
        if (!platform || !trackId) continue;
        const scope = open
          ? and(isNull(playHistory.userId), eq(playHistory.platform, platform), sql`${playHistory.trackData}->>'id' = ${trackId}`)
          : and(eq(playHistory.userId, uid!), eq(playHistory.platform, platform), sql`${playHistory.trackData}->>'id' = ${trackId}`);
        const rows = await db.delete(playHistory).where(scope).returning({ id: playHistory.id });
        removed.push(...rows);
      }
      return NextResponse.json({ success: true, removed: removed.length });
    }

    if (action === "clear_history") {
      const historyOwner = open ? isNull(playHistory.userId) : eq(playHistory.userId, uid!);
      const statsOwner = open ? isNull(trackPlayStats.userId) : eq(trackPlayStats.userId, uid!);
      await db.delete(playHistory).where(historyOwner);
      // 流水与累计统计同源：清空历史即重置播放次数，避免留下「看不见却还在涨」的幽灵计数
      await db.delete(trackPlayStats).where(statsOwner);
      return NextResponse.json({ success: true });
    }

    if (action === "add_to_playlist") {
      const pid = Number(body.playlistId);
      const trackId = String(body.track?.id ?? "");
      if (!pid || !body.track || !trackId) {
        return NextResponse.json({ success: false, error: "缺少歌单 ID 或曲目" }, { status: 400 });
      }
      const pl = await requireOwnedPlaylist(pid);
      if (!pl) return NextResponse.json({ success: false, error: "歌单不存在" }, { status: 404 });
      // 去重按「歌单 + 平台 + 曲目原生 ID」三元组判定（旧逻辑只看 platform，会导致同平台第二首永远加不进来）
      const [dup] = await db
        .select({ id: playlistTracks.id })
        .from(playlistTracks)
        .where(
          and(
            eq(playlistTracks.playlistId, pid),
            eq(playlistTracks.platform, String(body.track.platformId)),
            sql`${playlistTracks.trackData}->>'id' = ${trackId}`
          )
        )
        .limit(1);
      if (dup) {
        return NextResponse.json({ success: true, added: false, message: "已在歌单中" });
      }
      await db.insert(playlistTracks).values({
        playlistId: pid,
        platform: body.track.platformId,
        trackData: body.track,
      });
      return NextResponse.json({ success: true, added: true });
    }

    if (action === "remove_from_playlist") {
      const pid = Number(body.playlistId);
      const tid = String(body.trackId);
      if (!pid || !tid) {
        return NextResponse.json({ success: false, error: "缺少参数" }, { status: 400 });
      }
      const pl = await requireOwnedPlaylist(pid);
      if (!pl) return NextResponse.json({ success: false, error: "歌单不存在" }, { status: 404 });
      const rows = await db
        .select()
        .from(playlistTracks)
        .where(eq(playlistTracks.playlistId, pid));
      const target = rows.find(r => String((r.trackData as { id?: string } | null)?.id) === tid && (!body.platform || r.platform === String(body.platform)));
      if (target) await db.delete(playlistTracks).where(eq(playlistTracks.id, target.id));
      return NextResponse.json({ success: true });
    }

    if (action === "delete_playlist") {
      const pid = Number(body.playlistId);
      if (!pid) return NextResponse.json({ success: false, error: "缺少歌单 ID" }, { status: 400 });
      const pl = await requireOwnedPlaylist(pid);
      if (!pl) return NextResponse.json({ success: false, error: "歌单不存在" }, { status: 404 });
      await db.delete(playlistTracks).where(eq(playlistTracks.playlistId, pid));
      await db.delete(userPlaylists).where(eq(userPlaylists.id, pid));
      return NextResponse.json({ success: true });
    }

    if (action === "create_playlist") {
      const [row] = await db
        .insert(userPlaylists)
        .values({
          userId: uid,
          name: body.name || "我的新歌单",
          description: body.description || "Music Holo 自定义收藏",
          cover: null,
        })
        .returning();
      return NextResponse.json({ success: true, data: row });
    }

    return NextResponse.json({ success: false, error: "未知操作" }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "操作失败" },
      { status: 500 }
    );
  }
}
