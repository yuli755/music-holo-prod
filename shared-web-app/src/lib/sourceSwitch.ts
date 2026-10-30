import type { MusicInfo, RawPlatformTrack } from "@/types/music";
import { toMusicInfo, type PlatformId } from "@/lib/platforms";
import { catalogService } from "@/lib/services";

/**
 * 跨平台同曲查找（客户端版「换源」引擎）
 * ------------------------------------------------------------------
 * 对标 QQ/网易云的「音质与音源切换」面板：聚合器独有能力——同一首歌在
 * 多个平台的曲库都有收录，用户可以显式选择从哪个平台播，而不是被动等待
 * 解析失败后的自动换源。
 * 评分口径与服务端 lib/crossPlatform.ts 的 findNeteaseEquivalent 保持一致：
 * 标题一致 + 版本标签一致 + 歌手一致 + 时长吻合；歌手完全不一致一票否决
 * （绝不用翻唱冒充原唱）。
 */

export interface EquivalentCandidate {
  track: RawPlatformTrack;
  score: number;
  reason: string;
}

export interface EquivalentGroup {
  platform: PlatformId;
  candidates: EquivalentCandidate[];
}

export interface EquivalentsResult {
  groups: EquivalentGroup[];
  /** 每个平台的搜索失败原因（诚实展示，绝不伪造条目） */
  errors: Record<string, string>;
  searched: number;
}

/** 归一化标题：去括号内容（Live/伴奏/Remix 等）、标点、空白，小写 */
function normalizeTitle(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/[（(【\[].*?[）)】\]]/g, " ")
    .replace(/[\s\-_–—·,，.。!！?？'"“”‘’:：;；/\\|]+/g, "")
    .trim();
}

/** 括号内的版本标签（live / 伴奏 / dj / remix / 翻唱 等） */
function versionTags(s: string): Set<string> {
  const tags = new Set<string>();
  const m = (s || "").toLowerCase().match(/[（(【\[][^）)】\]]*[）)】\]]/g) || [];
  for (const seg of m) {
    const inner = seg.replace(/[（(【\[）)】\]]/g, "");
    for (const kw of ["live", "伴奏", "dj", "remix", "翻唱", "合唱", "demo", "acoustic"]) {
      if (inner.includes(kw)) tags.add(kw);
    }
  }
  return tags;
}

function artistSet(s: string): Set<string> {
  return new Set(
    (s || "")
      .toLowerCase()
      .split(/[\/、,，&＆\s]+/)
      .map((x) => x.trim())
      .filter(Boolean)
  );
}

function scoreCandidate(src: MusicInfo, cand: RawPlatformTrack): { score: number; reason: string } {
  const info = toMusicInfo(cand);
  let score = 0;
  const reasons: string[] = [];

  const a = normalizeTitle(src.name);
  const b = normalizeTitle(info.name);
  if (a && a === b) {
    score += 50;
    reasons.push("标题一致");
  } else if (a && b && (a.includes(b) || b.includes(a))) {
    score += 30;
    reasons.push("标题包含");
  } else {
    return { score: 0, reason: "标题不匹配" };
  }

  const ta = versionTags(src.name);
  const tb = versionTags(info.name);
  const tagMismatch = [...ta].some((t) => !tb.has(t)) || [...tb].some((t) => !ta.has(t));
  if (tagMismatch) {
    score -= 25;
    reasons.push("版本标签不一致");
  } else if (ta.size > 0) {
    score += 10;
    reasons.push("版本标签一致");
  }

  const sa = artistSet(src.artist);
  const sb = artistSet(info.artist);
  const overlap = [...sa].filter((x) => sb.has(x)).length;
  if (sa.size > 0 && overlap === sa.size) {
    score += 30;
    reasons.push("歌手一致");
  } else if (overlap > 0) {
    score += 15;
    reasons.push("歌手部分一致");
  } else {
    return { score: Math.min(score - 20, 45), reason: [...reasons, "歌手不一致（一票否决）"].join("，") };
  }

  if (src.duration > 0 && info.duration > 0) {
    const diff = Math.abs(src.duration - info.duration);
    if (diff <= 6) {
      score += 15;
      reasons.push(`时长吻合(±${diff}s)`);
    } else if (diff <= 20) {
      score += 5;
    } else {
      score -= 10;
      reasons.push(`时长差${diff}s`);
    }
  }

  return { score, reason: reasons.join("，") };
}

/** 合格阈值：与服务端换源一致（≥60 才认同一首歌） */
export const EQUIVALENT_THRESHOLD = 60;

/**
 * 在全部已接入平台的公开目录中查找同一首歌。
 * @param info 当前播放曲目
 * @param maxPerPlatform 每个平台保留的最佳候选数
 */
export async function findPlatformEquivalents(
  info: MusicInfo,
  maxPerPlatform = 3
): Promise<EquivalentsResult> {
  const errors: Record<string, string> = {};
  // 只搜歌名（去版本括号），零结果时再试「歌名 歌手」组合——与服务端口径一致
  const title = info.name.replace(/[（(【\[].*?[）)】\]]/g, "").trim();
  const artist = (info.artist.split(/[\/、,，&]/)[0] || "").trim();
  if (!title) return { groups: [], errors, searched: 0 };

  const res = await catalogService.search(title, "all");
  if (!res.ok && res.data.tracks.length === 0) {
    if (!res.error) return { groups: [], errors, searched: 0 };
    errors.all = res.error?.detail ?? "搜索失败";
    return { groups: [], errors, searched: 0 };
  }
  Object.assign(errors, res.data.errors ?? {});

  let pool = res.data.tracks;
  if (pool.length === 0 && artist) {
    const retry = await catalogService.search(`${title} ${artist}`, "all");
    pool = retry.data.tracks;
    Object.assign(errors, retry.data.errors ?? {});
  }

  const byPlatform = new Map<PlatformId, EquivalentCandidate[]>();
  for (const cand of pool) {
    if (cand.platformId === info.platform) continue; // 当前平台另行标注，不重复列出
    const { score, reason } = scoreCandidate(info, cand);
    if (score < EQUIVALENT_THRESHOLD) continue;
    const list = byPlatform.get(cand.platformId) ?? [];
    if (list.length < maxPerPlatform) {
      list.push({ track: cand, score, reason });
      byPlatform.set(cand.platformId, list);
    }
  }

  const groups: EquivalentGroup[] = [...byPlatform.entries()]
    .map(([platform, candidates]) => ({
      platform,
      candidates: candidates.sort((x, y) => y.score - x.score),
    }))
    .sort((a, b) => b.candidates[0].score - a.candidates[0].score);

  return { groups, errors, searched: pool.length };
}
