import { NextResponse } from "next/server";

const NE_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Referer: "https://music.163.com/",
};

const https = (s: string) => {
  if (!s) return "";
  if (s.startsWith("//")) return `https:${s}`;
  return s.replace(/^http:\/\//i, "https://");
};

/**
 * 歌手专区列表 API
 * - GET ?category=1001&page=1&limit=24
 * 支持分类：
 * - top: 热门歌手
 * - 1001: 华语男歌手
 * - 1002: 华语女歌手
 * - 1003: 华语乐队/组合
 * - 2001: 欧美男歌手
 * - 2002: 欧美女歌手
 * - 2003: 欧美乐队/组合
 * - 6001: 日本歌手
 * - 7001: 韩国歌手
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const category = searchParams.get("category") || "top";
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const limit = Math.min(60, Math.max(12, parseInt(searchParams.get("limit") || "24", 10)));
  const offset = (page - 1) * limit;

  try {
    let url: string;
    if (category === "top") {
      url = `https://music.163.com/api/artist/top?offset=${offset}&limit=${limit}`;
    } else {
      url = `https://music.163.com/api/artist/list?categoryCode=${encodeURIComponent(
        category
      )}&offset=${offset}&limit=${limit}`;
    }

    const res = await fetch(url, {
      headers: NE_HEADERS,
      cache: "no-store",
    });
    const data = await res.json();
    const rawArtists = data?.artists || [];

    const artists = rawArtists.map((a: any) => ({
      id: String(a.id),
      name: a.name,
      picUrl: https(a.picUrl || a.img1v1Url || ""),
      musicSize: a.musicSize || 0,
      albumSize: a.albumSize || 0,
      alias: a.alias || [],
    }));

    return NextResponse.json({
      success: true,
      category,
      page,
      limit,
      total: data?.total || (data?.more ? page * limit + 60 : artists.length),
      hasMore: !!data?.more,
      data: artists,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "获取歌手列表失败" },
      { status: 500 }
    );
  }
}
