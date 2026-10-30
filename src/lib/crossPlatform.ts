import type { MusicInfo, RawPlatformTrack } from "@/types/music";
import { PLATFORM_ADAPTERS } from "@/lib/adapters";
import { toMusicInfo } from "@/lib/platforms";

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

/** 归一化标题：去括号内容（Live/伴奏/Remix 等）、标点、空白，小写 */
function normalizeTitle(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/[（(【\[].*?[）)】\]]/g, " ")
    .replace(/[\s\-_–—·,，.。!！?？'"“”‘’:：;；/\\|]+/g, "")
    .trim();
}

/** 括号内的版本标签（live / 伴奏 / dj / remix / 翻唱 / 合唱 等） */
function versionTags(s: string): Set<string> {
  const tags = new Set<string>();
  const m = (s || "").toLowerCase().match(/[（(【\[]([^）)】\]]*)[）)】\]]/g) || [];
  for (const seg of m) {
    const inner = seg.replace(/[（(【\[）)】\]]/g, "");
    for (const kw of ["live", "伴奏", "dj", "remix", "翻唱", "合唱", "粤语", "国语", "高音", "ai", "demo", "acoustic"]) {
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
  const candInfo = toMusicInfo(cand);
  let score = 0;
  const reasons: string[] = [];

  // 标题
  const a = normalizeTitle(src.name);
  const b = normalizeTitle(candInfo.name);
  if (a && a === b) {
    score += 50;
    reasons.push("标题一致");
  } else if (a && b && (a.includes(b) || b.includes(a))) {
    score += 30;
    reasons.push("标题包含");
  } else {
    return { score: 0, reason: "标题不匹配" };
  }

  // 版本标签（Live / 伴奏 等）必须一致，避免把录音室版换成伴奏
  const ta = versionTags(src.name);
  const tb = versionTags(candInfo.name);
  const tagMismatch = [...ta].some((t) => !tb.has(t)) || [...tb].some((t) => !ta.has(t));
  if (tagMismatch) {
    score -= 25;
    reasons.push("版本标签不一致");
  } else if (ta.size > 0) {
    score += 10;
    reasons.push("版本标签一致");
  }

  // 歌手
  const sa = artistSet(src.artist);
  const sb = artistSet(candInfo.artist);
  const overlap = [...sa].filter((x) => sb.has(x)).length;
  if (sa.size > 0 && overlap === sa.size) {
    score += 30;
    reasons.push("歌手一致");
  } else if (overlap > 0) {
    score += 15;
    reasons.push("歌手部分一致");
  } else {
    // 歌手完全不一致：一票否决，绝不用他人翻唱冒充原唱
    return { score: Math.min(score - 20, 45), reason: [...reasons, "歌手不一致（一票否决）"].join("，") };
  }

  // 时长（±6 秒内加分）
  if (src.duration > 0 && candInfo.duration > 0) {
    const diff = Math.abs(src.duration - candInfo.duration);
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
  try {
    let results = await Promise.race([
      PLATFORM_ADAPTERS.netease.search(title, 1, 15),
      new Promise<RawPlatformTrack[]>((_, reject) =>
        controller.signal.addEventListener("abort", () => reject(new Error("跨平台匹配搜索超时")))
      ),
    ]);
    // 纯歌名零结果时，再试「歌名 歌手」组合
    if (results.length === 0 && artist) {
      results = await Promise.race([
        PLATFORM_ADAPTERS.netease.search(`${title} ${artist}`, 1, 15),
        new Promise<RawPlatformTrack[]>((_, reject) =>
          controller.signal.addEventListener("abort", () => reject(new Error("跨平台匹配搜索超时")))
        ),
      ]);
    }

    let best: CrossMatch | null = null;
    for (const cand of results) {
      if (cand.platformId !== "netease") continue;
      const { score, reason } = scoreCandidate(src, cand);
      if (!best || score > best.score) {
        best = { track: cand, musicInfo: toMusicInfo(cand), score, reason };
      }
    }
    const nearest = best
      ? { name: best.musicInfo.name, artist: best.musicInfo.artist, score: best.score, reason: best.reason }
      : null;
    return { match: best && best.score >= 60 ? best : null, nearest, searched: results.length };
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

