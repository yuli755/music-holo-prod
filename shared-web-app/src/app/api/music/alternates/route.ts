import { NextResponse } from "next/server";
import { resolvePublicDirectLink } from "@/lib/publicChannels";
import type { MusicInfo } from "@/types/music";

/**
 * 备选直链（播放器容灾）
 * 当 <audio> 报 MEDIA_ERR_SRC_NOT_SUPPORTED(4) 等错误时按需调用，
 * 返回其他公开通道中已通过探针校验的候选地址，供播放器逐个尝试。
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const musicInfo = body?.musicInfo as MusicInfo | undefined;
    const exclude: string[] = Array.isArray(body?.exclude) ? body.exclude : [];
    const quality = typeof body?.quality === "string" ? body.quality : "320k";

    if (!musicInfo?.id || !musicInfo?.platform) {
      return NextResponse.json({ success: false, error: "缺少 musicInfo" }, { status: 400 });
    }

    const { result, candidates, trace } = await resolvePublicDirectLink(musicInfo, quality, {
      probe: true,
      deadlineMs: 9000,
      maxCandidates: 4,
    });

    const usable = candidates.filter((c) => !exclude.includes(c.url));

    return NextResponse.json({
      success: usable.length > 0,
      primary: result ? { url: result.url, channel: result.channel, quality: result.quality } : null,
      candidates: usable,
      trace,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "获取备选直链失败", candidates: [] },
      { status: 500 }
    );
  }
}
