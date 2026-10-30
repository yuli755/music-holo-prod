import { NextResponse } from "next/server";
import { httpUrl, fetchNeteasePlaylistMeta, fetchNeteasePlaylistTracks } from "@/lib/neteasePlaylist";

const NE_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Referer: "https://music.163.com/",
};

/** 歌单广场详情单次返回的曲目上限（保证响应速度） */
const MAX_DETAIL_TRACKS = 300;

/**
 * 歌单广场与公开歌单详情 API
 * - GET ?cat=华语&page=1&limit=24  → 获取指定分类的精选歌单列表
 * - GET ?id=13408311640            → 获取歌单详情与完整曲目快照（最多 300 首）
 *
 * 曲目抓取统一走 @/lib/neteasePlaylist：
 * 旧的 `/api/playlist/detail` 已被网易云下线（返回 `{"code":20001}`），
 * 现改用 `v6/playlist/detail` + `v3/song/detail` 分批补齐。
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  // 1) 歌单详情与曲目
  if (id) {
    try {
      const meta = await fetchNeteasePlaylistMeta(id);
      if (!meta) {
        return NextResponse.json({ success: false, error: "未找到该歌单或歌单受限" }, { status: 404 });
      }
      const tracks = await fetchNeteasePlaylistTracks(meta, MAX_DETAIL_TRACKS);

      return NextResponse.json({
        success: true,
        data: {
          id: meta.id,
          name: meta.name,
          cover: meta.cover,
          description: meta.description,
          playCount: meta.playCount,
          trackCount: meta.trackCount || tracks.length,
          tags: meta.tags,
          creator: meta.creator,
          tracks,
        },
      });
    } catch (err: unknown) {
      return NextResponse.json(
        { success: false, error: err instanceof Error ? err.message : "获取歌单详情失败" },
        { status: 500 }
      );
    }
  }

  // 2) 歌单广场分页列表
  const cat = searchParams.get("cat") || "全部";
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const limit = Math.min(48, Math.max(12, parseInt(searchParams.get("limit") || "24", 10)));
  const offset = (page - 1) * limit;

  try {
    const listUrl = `https://music.163.com/api/playlist/list?cat=${encodeURIComponent(
      cat
    )}&order=hot&offset=${offset}&limit=${limit}`;

    const res = await fetch(listUrl, {
      headers: NE_HEADERS,
      cache: "no-store",
    });
    const data = await res.json();
    const playlists = (data?.playlists || []).map((p: any) => ({
      id: String(p.id),
      name: p.name,
      cover: httpUrl(p.coverImgUrl),
      playCount: p.playCount,
      trackCount: p.trackCount,
      creator: {
        nickname: p.creator?.nickname || "音乐人",
        avatar: httpUrl(p.creator?.avatarUrl || ""),
      },
      description: p.description,
      tags: p.tags || [],
    }));

    return NextResponse.json({
      success: true,
      cat,
      page,
      limit,
      total: data?.total || playlists.length,
      data: playlists,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "获取歌单列表失败" },
      { status: 500 }
    );
  }
}
