import { NextResponse } from "next/server";
import { db } from "@/db";
import { userPlaylists, playlistTracks } from "@/db/schema";
import {
  errorMessage,
  fetchNeteasePlaylistMeta,
  fetchNeteasePlaylistTracks,
  inputContainsUrl,
  resolveNeteasePlaylistId,
} from "@/lib/neteasePlaylist";
import { hasAnyUser, getSessionUser } from "@/lib/session";

/** 单个歌单导入曲目上限（防超大歌单拖垮导入与存储） */
const MAX_TRACKS = 500;
/** 单次 INSERT 的曲目条数（jsonb 体积大，分批写避免参数包过大） */
const INSERT_BATCH = 100;

/**
 * 网易云歌单导入（曲目快照）：
 * 1. 解析输入 —— 纯数字 ID、分享文案、标准链接、163cn.tv 短链（跟随跳转）
 * 2. 拉取歌单详情与完整曲目快照（v6 详情 + v3 批量，上限 500 首）
 * 3. 新建本地歌单并批量写入曲目快照（trackData 即时播放所需全部字段）
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawInput = String(body?.id ?? body?.playlistId ?? body?.url ?? "").trim();

    // 鉴权放在最前面：未登录就该立刻得到「需要登录」，而不是先花几秒去抓上游歌单
    // 再被拒。（旧顺序把这段检查放在 tracks 拉完之后，用户观感是「点了导入转很久才说没权限」。）
    const hasUsers = await hasAnyUser();
    const sessionUser = hasUsers ? await getSessionUser(request) : null;
    if (hasUsers && !sessionUser) {
      return NextResponse.json({ success: false, error: "需要登录后使用", code: "AUTH_REQUIRED" }, { status: 401 });
    }

    const playlistId = await resolveNeteasePlaylistId(rawInput);
    if (!playlistId) {
      // 贴了链接却解析不出 ID：多半是短链跳转遇到瞬时网络故障（已实测容器冷启动首跳 TLS 偶发断开）
      const hasUrl = inputContainsUrl(rawInput);
      return NextResponse.json(
        {
          success: false,
          error: hasUrl
            ? "短链解析失败：网络异常或跳转超时，请稍后重试，或改为粘贴歌单 ID / 完整链接"
            : "无法识别歌单：请粘贴歌单 ID、分享链接或 163cn.tv 短链（分享文案可整段粘贴）",
        },
        { status: hasUrl ? 504 : 400 }
      );
    }

    // ===== 拉取歌单详情 =====
    const meta = await fetchNeteasePlaylistMeta(playlistId);
    if (!meta) {
      return NextResponse.json(
        { success: false, error: "歌单不存在、已删除或已设为隐私" },
        { status: 404 }
      );
    }

    // ===== 曲目快照（上限 MAX_TRACKS） =====
    const tracks = await fetchNeteasePlaylistTracks(meta, MAX_TRACKS);
    if (!tracks.length) {
      return NextResponse.json({ success: false, error: "歌单内没有可导入的曲目" }, { status: 422 });
    }

    // ===== 新建本地歌单 + 批量写快照 =====
    // 归属当前登录用户（上方已鉴权）；系统尚无用户（本地开放模式）时为 null 共享
    // 歌单封面优先用首个曲目的封面：外部封面常被防盗链拦截，曲目封面走 /api/img 白名单更稳
    const cover = tracks[0]?.picUrl || meta.cover;

    const [row] = await db
      .insert(userPlaylists)
      .values({
        userId: sessionUser?.id ?? null,
        name: meta.name.slice(0, 100),
        cover: cover || null,
        description:
          meta.trackCount > tracks.length
            ? `导入自网易云歌单（ID ${playlistId}，共 ${meta.trackCount} 首，已导入前 ${tracks.length} 首）`
            : `导入自网易云歌单（ID ${playlistId}，共 ${tracks.length} 首）`,
      })
      .returning();

    const values = tracks.map((track) => ({
      playlistId: row.id,
      platform: "netease",
      trackData: track,
    }));
    for (let i = 0; i < values.length; i += INSERT_BATCH) {
      await db.insert(playlistTracks).values(values.slice(i, i + INSERT_BATCH));
    }

    return NextResponse.json({
      success: true,
      data: {
        playlistId: row.id,
        name: row.name,
        cover: row.cover,
        imported: values.length,
        total: meta.trackCount,
        truncated: meta.trackCount > values.length,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: `导入失败：${errorMessage(error)}` },
      { status: 502 }
    );
  }
}
