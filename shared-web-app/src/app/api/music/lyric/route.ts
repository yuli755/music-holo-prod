import { NextResponse } from "next/server";
import { NeteaseAdapter } from "@/lib/adapters";
import { getSourceForRequest } from "@/lib/sourceStore";
import { isLxScript, loadLxScript, requestLyric } from "@/lib/lxRuntime";
import { getPlatform, toLxMusicInfo } from "@/lib/platforms";
import { findNeteaseEquivalent } from "@/lib/crossPlatform";
import type { MusicInfo } from "@/types/music";

/**
 * 歌词获取优先级：
 * 1. 已启用音源若声明了 lyric 动作 → LX lyric
 * 2. 网易云曲目 → 网易云官方歌词（含翻译）
 * 3. QQ / 酷狗等其他平台 → 跨平台匹配网易云同一首歌后取其歌词
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const musicInfo = body?.musicInfo as MusicInfo | undefined;
    if (!musicInfo?.id || !musicInfo?.platform) {
      return NextResponse.json({ success: false, error: "缺少 musicInfo" }, { status: 400 });
    }

    // 1) LX 音源歌词
    try {
      const src = await getSourceForRequest(body?.sourceId ? Number(body.sourceId) : null);
      const lxKey = getPlatform(musicInfo.platform)?.lxKey ?? null;
      if (isLxScript(src.code) && lxKey) {
        const loaded = await loadLxScript(src.code);
        if (loaded.sources[lxKey]) {
          const r = await requestLyric(loaded, lxKey, toLxMusicInfo(musicInfo, loaded.sources[lxKey].qualitys));
          if (r?.lyric) {
            return NextResponse.json({ success: true, lyric: r.lyric, tlyric: r.tlyric, via: `lx:${src.name}` });
          }
        }
      }
    } catch {
      /* 音源不提供歌词时继续 */
    }

    // 2) 网易云官方歌词
    let neteaseId: string | null = musicInfo.platform === "netease" ? String(musicInfo.id) : null;
    let via = "netease-api";

    // 3) 其他平台：跨平台匹配
    if (!neteaseId) {
      const match = await findNeteaseEquivalent(musicInfo, 6000);
      if (match) {
        neteaseId = match.musicInfo.id;
        via = `cross-platform:netease:${match.musicInfo.name}`;
      }
    }

    if (neteaseId && NeteaseAdapter.getLyric) {
      const r = await NeteaseAdapter.getLyric(neteaseId);
      return NextResponse.json({
        success: true,
        lyric: r.lyric,
        tlyric: r.tlyric ?? "",
        yrc: r.yrc ?? "",
        via,
      });
    }

    return NextResponse.json({ success: true, lyric: "", tlyric: "", yrc: "", via: "none" });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "获取歌词失败" },
      { status: 500 }
    );
  }
}
