import { NextResponse } from "next/server";
import { NeteaseAdapter } from "@/lib/adapters";
import { findNeteaseEquivalent } from "@/lib/crossPlatform";
import type { MusicInfo } from "@/types/music";

/**
 * 歌曲评论（网易云标志性的「热门评论」）
 * 网易云曲目直接取评论；QQ / 酷狗曲目先跨平台匹配到网易云同一首歌再取评论。
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const musicInfo = body?.musicInfo as MusicInfo | undefined;
    if (!musicInfo?.id || !musicInfo?.platform) {
      return NextResponse.json({ success: false, error: "缺少 musicInfo" }, { status: 400 });
    }

    let neteaseId: string | null = musicInfo.platform === "netease" ? String(musicInfo.id) : null;
    let matchedName: string | null = null;
    if (!neteaseId) {
      const match = await findNeteaseEquivalent(musicInfo, 6000);
      if (match) {
        neteaseId = match.musicInfo.id;
        matchedName = `${match.musicInfo.name} - ${match.musicInfo.artist}`;
      }
    }

    if (!neteaseId || !NeteaseAdapter.getComments) {
      return NextResponse.json({ success: true, total: 0, hot: [], latest: [], matchedName: null });
    }

    const limit = Math.min(30, Math.max(5, Number(body?.limit) || 20));
    const data = await NeteaseAdapter.getComments(neteaseId, limit);
    return NextResponse.json({ success: true, ...data, neteaseId, matchedName });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "获取评论失败", hot: [], latest: [] },
      { status: 502 }
    );
  }
}
