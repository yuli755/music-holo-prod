/**
 * 网易云「受限曲目」查找
 * ------------------------------------------------------------------
 * 问题（2026-12-05 实测）：
 *   网易云匿名搜索对部分歌手（如周杰伦）**不返回原唱**，
 *   `cloudsearch` 与 `search/get` 的前 10 条全是翻唱；
 *   `artist/{id}` 的 hotSongs 也不包含这些曲目。
 *
 *   但 `GET /api/v1/artist/songs?id=<歌手>&offset=&limit=&order=hot`
 *   能返回完整曲库 —— 晴天 186016、稻香 185709、七里香 186001 都能拿到。
 *
 * 做法：当搜索无结果时，按「歌手 → 全部歌曲 → 标题精确匹配」回查一次。
 * 这是搜索接口的补充，不改变正常搜索路径。
 *
 * 纯解析逻辑与网络分离，便于 Node 直跑测试。
 */

import { fetchRetry } from "../httpRetry.ts";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const NE_HEADERS = {
  Referer: "https://music.163.com/",
  "User-Agent": UA,
  Cookie: "os=pc; appver=9.1.30",
};

/** 归一化标题：去括号内容、标点、空白，小写 */
export function normalizeTitle(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/[（(【\[].*?[）)】\]]/g, " ")
    .replace(/[\s\-_–—·,，.。!！?？'"“”‘’:：;；/\\|]+/g, "")
    .trim();
}

/** 从歌手搜索结果里挑出完全同名的那位（避免「周杰伦.」「Jay」之类干扰） */
export function pickArtist(list: unknown, name: string): { id: string; name: string } | null {
  const items = Array.isArray(list) ? list : [];
  const target = String(name || "").trim().toLowerCase();
  if (!target) return null;
  for (const item of items) {
    const artistName = String((item as any)?.name ?? "").trim();
    const id = String((item as any)?.id ?? "").trim();
    if (id && artistName.toLowerCase() === target) return { id, name: artistName };
  }
  return null;
}

/**
 * 在歌手曲库中按标题+歌手精确匹配。
 *
 * 只接受「标题归一化后完全相等」且「歌手包含目标歌手」的条目 ——
 * 宁可找不到，也不能把翻唱当成原唱（跨平台换源的一票否决原则同理）。
 *
 * 版本标签必须一致：「晴天 (Live)」不能顶替「晴天」。
 * 归一化会去掉括号内容，因此这里额外比较括号里的版本标签。
 */
const VERSION_KEYWORDS = [
  "live",
  "伴奏",
  "dj",
  "remix",
  "翻唱",
  "合唱",
  "女声",
  "男声",
  "纯音乐",
  "钢琴版",
  "弦乐版",
  "demo",
  "acoustic",
  "现场",
];

/** 提取括号内的版本标签集合 */
export function versionTags(s: string): Set<string> {
  const tags = new Set<string>();
  const segments = String(s || "").toLowerCase().match(/[（(【\[](.*?)[）)】\]]/g) || [];
  for (const seg of segments) {
    const inner = seg.replace(/[（(【\[）)】\]]/g, "");
    for (const kw of VERSION_KEYWORDS) {
      if (inner.includes(kw)) tags.add(kw);
    }
  }
  return tags;
}

export function pickSong(
  songs: unknown,
  title: string,
  artist: string
): { id: string; name: string; artist: string; duration: number } | null {
  const items = Array.isArray(songs) ? songs : [];
  const wantTitle = normalizeTitle(title);
  const wantArtist = String(artist || "").trim().toLowerCase();
  const wantTags = versionTags(title);
  if (!wantTitle) return null;

  for (const item of items) {
    const song = item as any;
    const songTitle = normalizeTitle(song?.name);
    if (songTitle !== wantTitle) continue;

    // 版本标签必须一致：录音室原唱不能被 Live / 伴奏 / 翻唱版顶替
    const candTags = versionTags(String(song?.name ?? ""));
    const tagMismatch =
      [...wantTags].some((t) => !candTags.has(t)) || [...candTags].some((t) => !wantTags.has(t));
    if (tagMismatch) continue;

    const artists: string[] = (song?.ar || song?.artists || []).map((a: any) =>
      String(a?.name ?? "").trim()
    );
    // 歌手必须匹配（任一歌手包含目标即可，兼容「周杰伦 / 温岚」这类合唱）
    const artistOk =
      !wantArtist ||
      artists.some((n) => n.toLowerCase().includes(wantArtist) || wantArtist.includes(n.toLowerCase()));
    if (!artistOk) continue;
    return {
      id: String(song.id),
      name: String(song.name),
      artist: artists.join(" / "),
      duration: Math.round(Number(song.dt ?? song.duration ?? 0) / 1000),
    };
  }
  return null;
}

/* ============================ 网络 ============================ */

async function getJsonSafe(url: string, timeoutMs = 10000): Promise<any> {
  try {
    const res = await fetchRetry(
      url,
      { headers: NE_HEADERS, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) },
      { attempts: 2, baseDelayMs: 200, label: "netease-artist-songs" }
    );
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    if (!text || text.startsWith("<")) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * 回查曲目：歌手 → 曲库 → 精确匹配。
 *
 * @param maxPages 最多翻几页（每页 100 首）。取 3 页覆盖前 300 首热门，
 *                 足以命中绝大多数常见曲目，同时避免热门歌手翻几十页。
 */
export async function lookupNeteaseByArtist(
  title: string,
  artist: string,
  maxPages = 3
): Promise<{ id: string; name: string; artist: string; duration: number } | null> {
  const cleanTitle = String(title || "").trim();
  const cleanArtist = String(artist || "").split(/[\/、,，&]/)[0]?.trim() || "";
  if (!cleanTitle || !cleanArtist) return null;

  const search = await getJsonSafe(
    `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(cleanArtist)}&type=100&limit=5`
  );
  const target = pickArtist(search?.result?.artists, cleanArtist);
  if (!target) return null;

  for (let page = 0; page < maxPages; page += 1) {
    const data = await getJsonSafe(
      `https://music.163.com/api/v1/artist/songs?id=${encodeURIComponent(target.id)}&offset=${
        page * 100
      }&limit=100&order=hot`
    );
    const songs = data?.songs;
    if (!Array.isArray(songs) || !songs.length) break;
    const hit = pickSong(songs, cleanTitle, cleanArtist);
    if (hit) return hit;
  }
  return null;
}
