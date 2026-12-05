/**
 * 同曲匹配打分
 * ------------------------------------------------------------------
 * 跨平台换源的判定内核。这里每一条规则都直接对应一次错播风险：
 *   - 标题不一致 → 换成了别的歌；
 *   - 版本标签不一致（Live / 伴奏 / Remix）→ 换成了另一个版本；
 *   - 歌手不一致 → 用翻唱冒充原唱（一票否决，不允许绕过）。
 *
 * 抽成纯模块以便直接测试：错误的匹配比不匹配更难被发现。
 */

import type { MusicInfo, RawPlatformTrack } from "@/types/music";
import { toMusicInfo } from "./platforms.ts";

/** 归一化标题：去括号内容（Live/伴奏/Remix 等）、标点、空白，小写 */
export function normalizeTitle(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/[（(【\[].*?[）)】\]]/g, " ")
    .replace(/[\s\-_–—·,，.。!！?？'"“”‘’:：;；/\\|]+/g, "")
    .trim();
}

const VERSION_KEYWORDS = ["live", "伴奏", "dj", "remix", "翻唱", "合唱", "粤语", "国语", "高音", "ai", "demo", "acoustic", "女声", "男声", "纯音乐", "钢琴版", "弦乐版"];

/** 括号内的版本标签 */
export function versionTags(s: string): Set<string> {
  const tags = new Set<string>();
  const segments = (s || "").toLowerCase().match(/[（(【\[]([^）)】\]]*)[）)】\]]/g) || [];
  for (const seg of segments) {
    const inner = seg.replace(/[（(【\[）)】\]]/g, "");
    for (const kw of VERSION_KEYWORDS) {
      if (inner.includes(kw)) tags.add(kw);
    }
  }
  return tags;
}

export function artistSet(s: string): Set<string> {
  return new Set(
    (s || "")
      .toLowerCase()
      .split(/[\/、,，&＆\s]+/)
      .map((x) => x.trim())
      .filter(Boolean)
  );
}

/**
 * 给候选打分。
 * 返回 score=0 且 reason=标题不匹配 表示不可用；
 * 歌手不一致时分数被压到 45 以下（低于 60 阈值），保证不会被采用。
 */
export function scoreCandidate(src: MusicInfo, cand: RawPlatformTrack): { score: number; reason: string } {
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

  // 版本标签（Live / 伴奏 / Remix 等）必须一致。
  // 一票否决而不是扣分：录音室原唱与 Live 版是同名不同曲，
  // 单纯扣 25 分仍可能超过 60 阈值被采用（实测 70 分）。
  const ta = versionTags(src.name);
  const tb = versionTags(candInfo.name);
  const tagMismatch = [...ta].some((t) => !tb.has(t)) || [...tb].some((t) => !ta.has(t));
  if (tagMismatch) {
    return {
      score: Math.min(score - 25, 45),
      reason: [...reasons, "版本标签不一致（一票否决）"].join("，"),
    };
  }
  if (ta.size > 0) {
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

/** 采用阈值：60 分以下视为「没有可信匹配」 */
export const MATCH_THRESHOLD = 60;
