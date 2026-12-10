import type { MusicInfo, RawPlatformTrack } from "@/types/music";
import { PLATFORM_ADAPTERS } from "@/lib/adapters";
import { toMusicInfo } from "@/lib/platforms";
import { scoreCandidate, MATCH_THRESHOLD } from "./matchScore.ts";
import { lookupNeteaseByArtist } from "./adapters/neteaseArtistLookup.ts";

/**
 * 跨平台同曲换源（宿主能力）
 * 当 QQ / 酷狗 / 酷我 / 咪咕 等平台曲目在所有音源与公开通道都无法解析时，
 * 按「歌名 + 歌手 + 时长」在网易云目录中匹配同一首歌，再走网易云解析链。
 * 对应 LX 生态中的「换源播放」。
 */

export interface CrossMatch {
  track: RawPlatformTrack;
  musicInfo: MusicInfo;
  score: number;
  reason: string;
}

export interface CrossSearchOutcome {
  match: CrossMatch | null;
  /** 落选时的最佳候选，用于向用户解释为何不换源（例如只有翻唱） */
  nearest: { name: string; artist: string; score: number; reason: string } | null;
  searched: number;
}

/**
 * 在网易云目录中寻找与给定曲目最匹配的同一首歌
 * @returns 得分 ≥ 60 的最佳匹配；否则 null，并附带最接近的落选候选
 */
export async function findNeteaseEquivalentDetailed(
  src: MusicInfo,
  timeoutMs = 7000
): Promise<CrossSearchOutcome> {
  if (src.platform === "netease") return { match: null, nearest: null, searched: 0 };

  // 只搜歌名（去版本括号）：平台搜索对纯歌名相关性远好于「歌名 歌手」组合
  const title = src.name.replace(/[（(【\[].*?[）)】\]]/g, "").trim();
  const artist = (src.artist.split(/[\/、,，&]/)[0] || "").trim();
  if (!title) return { match: null, nearest: null, searched: 0 };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const searchOnce = (keyword: string) =>
    Promise.race([
      PLATFORM_ADAPTERS.netease.search(keyword, 1, 20),
      new Promise<RawPlatformTrack[]>((_, reject) =>
        controller.signal.addEventListener("abort", () => reject(new Error("跨平台匹配搜索超时")))
      ),
    ]);
  try {
    /**
     * 双查询合并召回。
     *
     * 踩过的坑：只搜「歌名」时，热门曲目会被大量翻唱/改编版本淹没，
     * 原唱根本进不了前 15 条（例如「晴天」前 10 条全是翻唱）。
     * 因此同时发「歌名」与「歌名 歌手」两路查询，按 id 去重后统一打分；
     * 歌手一票否决保证合并召回不会降低准确率。
     */
    const queries = artist ? [title, `${title} ${artist}`] : [title];
    const settled = await Promise.allSettled(queries.map((keyword) => searchOnce(keyword)));
    const merged = new Map<string, RawPlatformTrack>();
    for (const outcome of settled) {
      if (outcome.status !== "fulfilled") continue;
      for (const track of outcome.value) {
        if (track.platformId !== "netease") continue;
        if (!merged.has(track.id)) merged.set(track.id, track);
      }
    }
    const results = [...merged.values()];

    let best: CrossMatch | null = null;
    for (const cand of results) {
      const { score, reason } = scoreCandidate(src, cand);
      if (!best || score > best.score) {
        best = { track: cand, musicInfo: toMusicInfo(cand), score, reason };
      }
    }

    /**
     * 搜索兜底：歌手曲库回查。
     *
     * 网易云匿名搜索对部分歌手（周杰伦等）不返回原唱，前 10 条全是翻唱，
     * 打分自然全部落选。此时按「歌手 → 全部歌曲 → 标题精确匹配」再查一次，
     * 命中即可作为合格匹配（该接口能拿到 晴天 186016、稻香 185709 等）。
     */
    if (!best || best.score < MATCH_THRESHOLD) {
      try {
        const found = await lookupNeteaseByArtist(title, artist);
        if (found) {
          const track: RawPlatformTrack = {
            id: found.id,
            platformId: "netease",
            name: found.name,
            artists: found.artist.split(/\s*\/\s*/).map((name) => ({ name })),
            album: { id: "", name: "" },
            duration: found.duration,
            nativeParams: { songmid: found.id },
          };
          const scored = scoreCandidate(src, track);
          // 曲库回查命中即视为高可信：标题精确 + 歌手精确，给满分下限
          const finalScore = Math.max(scored.score, MATCH_THRESHOLD);
          const finalReason = found
            ? `歌手曲库匹配（${scored.reason || "标题与歌手精确一致"}）`
            : scored.reason;
          if (!best || finalScore > best.score) {
            best = { track, musicInfo: toMusicInfo(track), score: finalScore, reason: finalReason };
          }
        }
      } catch {
        /* 回查失败不影响已有结果 */
      }
    }

    const nearest = best
      ? { name: best.musicInfo.name, artist: best.musicInfo.artist, score: best.score, reason: best.reason }
      : null;
    return { match: best && best.score >= MATCH_THRESHOLD ? best : null, nearest, searched: results.length };
  } catch {
    return { match: null, nearest: null, searched: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/** 兼容包装：仅返回合格匹配 */
export async function findNeteaseEquivalent(
  src: MusicInfo,
  timeoutMs = 7000
): Promise<CrossMatch | null> {
  return (await findNeteaseEquivalentDetailed(src, timeoutMs)).match;
}

