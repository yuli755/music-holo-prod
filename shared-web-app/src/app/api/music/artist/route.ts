import { NextResponse } from "next/server";
import { NeteaseAdapter } from "@/lib/adapters";

/**
 * 歌手页：按歌手名查询网易云歌手资料与热门 50 首
 * GET /api/music/artist?name=李佳薇
 */
export async function GET(request: Request) {
  const name = (new URL(request.url).searchParams.get("name") || "").trim();
  if (!name) {
    return NextResponse.json({ success: false, error: "缺少歌手名" }, { status: 400 });
  }
  try {
    const profile = NeteaseAdapter.getArtist ? await NeteaseAdapter.getArtist(name) : null;
    if (!profile) {
      return NextResponse.json({ success: false, error: `未找到歌手「${name}」` }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: profile });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "获取歌手信息失败" },
      { status: 502 }
    );
  }
}
