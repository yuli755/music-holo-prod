import type { RawPlatformTrack } from "@/types/music";
import type { PlatformId } from "@/lib/platforms";
import { catalogService } from "@/lib/services";
import { pickFreshTracks } from "./queueUtils.ts";

/**
 * 续播种子：播放器内部持有的是 MusicInfo（artist 为拼接字符串），
 * 目录侧持有 RawPlatformTrack（artists 数组），这里两种形状都接受，
 * 取歌手时依次回退：artists[0] → artist 首段 → 歌名。
 */
export interface SimilarSeed {
  platform?: string;
  platformId?: string;
  id: string;
  name: string;
  artist?: string;
  artists?: Array<{ name?: string }>;
}

/**
 * 队列播完后的「相似续播」
 * ------------------------------------------------------------------
 * 目标：订单模式播到最后一首时不突兀地跳回第一首，而是续上 3 首相似曲目
 * （对标网易云的自动播推荐）。相似度用最简单可靠的信号：同平台 + 同歌手
 * （歌手名搜索天然按热度返回其热门作品），失败/无结果时返回空数组，
 * 调用方回落为顺序循环 —— 不因为推荐失败而停播。
 */

/**
 * 抓取与种子曲目相似的曲目（同平台歌手热门）。
 *
 * 失败一律返回 []（网络错误、平台无目录、空结果），由调用方决定是否回退；
 * 这里绝不抛错 —— 自动续播是锦上添花，不能影响正常播放链路。
 */
export async function fetchSimilarTracks(
  seed: SimilarSeed,
  limit = 3
): Promise<RawPlatformTrack[]> {
  const artist = seed.artists?.[0]?.name?.trim() || seed.artist?.split(" / ")[0]?.trim();
  const keyword = artist || seed.name?.trim();
  if (!keyword) return [];
  const platform = (seed.platformId ?? seed.platform ?? "") as PlatformId;
  if (!platform) return [];
  try {
    const res = await catalogService.search(keyword, platform);
    if (!res.ok || !res.data?.tracks?.length) return [];
    // 搜索结果里经常包含种子曲目本身，先剔掉再取 3 首，否则实际只能续上 2 首
    const seedKey = `${platform}:${seed.id}`;
    const candidates = res.data.tracks.filter((t) => `${t.platformId}:${t.id}` !== seedKey);
    return pickFreshTracks(candidates, [], limit);
  } catch {
    return [];
  }
}
