import { NextResponse } from "next/server";
import { NeteaseAdapter } from "@/lib/adapters";

/**
 * 专辑曲目：按专辑 id 拉取真实曲目列表
 * GET /api/music/album?id=34090
 */
export async function GET(request: Request) {
  const id = (new URL(request.url).searchParams.get("id") || "").trim();
  if (!id) {
    return NextResponse.json({ success: false, error: "缺少专辑 id" }, { status: 400 });
  }
  try {
    const tracks = NeteaseAdapter.getAlbumTracks ? await NeteaseAdapter.getAlbumTracks(id) : [];
    return NextResponse.json({ success: true, data: tracks });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "获取专辑曲目失败" },
      { status: 502 }
    );
  }
}
