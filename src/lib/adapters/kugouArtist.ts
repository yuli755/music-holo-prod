/**
 * 酷狗歌手资料
 * ------------------------------------------------------------------
 * 现状：歌手页此前只有网易云一个来源。酷狗有大量网易云没有的艺人
 * （尤其是网络歌手、翻唱达人），这些人在产品里点开歌手名只能得到空页。
 *
 * 本模块提供酷狗的公开歌手接口（已实测可用）：
 *   search/singer → 精确歌手（含同名艺人的大量干扰项，需要挑）
 *   singer/info   → 简介、歌曲数、专辑数、头像
 *   singer/song   → 热门歌曲
 *
 * 注意两个实测坑：
 *   1. search/singer 的 `data` 是**数组**而不是对象（与其它接口不一致）；
 *   2. 搜索结果含大量同名干扰（「李荣浩乐团全体成员」「广西李荣浩」「李荣浩fm」），
 *      必须优先取完全同名的那个，否则会把山寨艺人当成本人。
 *
 * 纯解析逻辑与网络分离，便于 Node 直跑测试。
 */

import { fetchRetry } from "../httpRetry.ts";

export interface KugouArtistProfile {
  id: string;
  name: string;
  avatar: string;
  briefDesc: string;
  musicSize: number;
  albumSize: number;
  hotSongs: Array<{ hash: string; name: string; duration: number; albumId: string }>;
  albums: Array<{ id: string; name: string; cover: string; size: number; publishTime: number }>;
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

/* ============================ 纯解析（可测） ============================ */

/** 头像 URL 的 {size} 占位符替换为指定尺寸 */
export function kugouImage(url: string, size = 240): string {
  const raw = String(url || "").trim();
  if (!raw) return "";
  return raw.replace("{size}", String(size));
}

/**
 * 从歌手搜索结果中挑出「本人」。
 * 优先完全同名；否则取第一个名字包含关键词的；再不行返回 null。
 */
export function pickSinger(list: unknown, name: string): { id: string; name: string } | null {
  const items = Array.isArray(list) ? list : [];
  const target = String(name || "").trim().toLowerCase();
  if (!target) return null;
  let fuzzy: { id: string; name: string } | null = null;
  for (const item of items) {
    const singerName = String((item as any)?.singername ?? "").trim();
    const id = String((item as any)?.singerid ?? "").trim();
    if (!singerName || !id) continue;
    const lower = singerName.toLowerCase();
    if (lower === target) return { id, name: singerName };
    if (!fuzzy && lower.includes(target)) fuzzy = { id, name: singerName };
  }
  return fuzzy;
}

/** 规范化歌手详情；缺字段一律兜底，不让 UI 拿到 undefined */
export function normalizeArtistInfo(data: any, fallbackName = ""): KugouArtistProfile | null {
  if (!data || typeof data !== "object") return null;
  const id = String(data.singerid ?? "").trim();
  if (!id) return null;
  return {
    id,
    name: String(data.singername || fallbackName || "未知歌手"),
    avatar: kugouImage(data.imgurl),
    briefDesc: String(data.profile || "").trim(),
    musicSize: Number(data.songcount) || 0,
    albumSize: Number(data.albumcount) || 0,
    hotSongs: [],
    albums: [],
  };
}

/** 规范化热门歌曲列表 */
export function normalizeHotSongs(list: unknown): KugouArtistProfile["hotSongs"] {
  const items = Array.isArray(list) ? list : [];
  return items
    .map((item: any) => ({
      hash: String(item?.hash ?? "").trim(),
      name: String(item?.songname || item?.filename || "").trim(),
      duration: Number(item?.duration) || 0,
      albumId: String(item?.album_id ?? "").trim(),
    }))
    .filter((song) => song.hash && song.name);
}

/** 规范化歌手专辑列表（酷狗 /singer/album） */
export function normalizeAlbums(list: unknown): KugouArtistProfile["albums"] {
  const items = Array.isArray(list) ? list : [];
  return items
    .map((item: any) => {
      // publishtime 形如 "2024-10-18 00:00:00"
      const published = String(item?.publishtime || "");
      const ts = published ? Date.parse(published.replace(" ", "T")) : 0;
      return {
        id: String(item?.albumid ?? "").trim(),
        name: String(item?.albumname ?? "").trim(),
        cover: kugouImage(item?.imgurl),
        size: Number(item?.songcount) || 0,
        publishTime: Number.isFinite(ts) ? ts : 0,
      };
    })
    .filter((album) => album.id && album.name);
}

/* ============================ 网络（失败即 null） ============================ */

async function getJsonSafe(url: string, timeoutMs = 10000): Promise<any> {
  try {
    const res = await fetchRetry(
      url,
      { headers: { "User-Agent": UA }, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) },
      { attempts: 2, baseDelayMs: 200, label: "kugou-artist" }
    );
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    if (!text || text.startsWith("<")) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 按名字取酷狗歌手资料（含热门歌曲） */
export async function fetchKugouArtist(name: string): Promise<KugouArtistProfile | null> {
  const keyword = String(name || "").trim();
  if (!keyword) return null;

  const search = await getJsonSafe(
    `http://mobilecdn.kugou.com/api/v3/search/singer?format=json&keyword=${encodeURIComponent(
      keyword
    )}&page=1&pagesize=8`
  );
  // 实测：search/singer 的 data 直接是数组
  const singer = pickSinger(search?.data, keyword);
  if (!singer) return null;

  const [info, songs, albums] = await Promise.all([
    getJsonSafe(`http://mobilecdn.kugou.com/api/v3/singer/info?singerid=${encodeURIComponent(singer.id)}`),
    getJsonSafe(
      `http://mobilecdn.kugou.com/api/v3/singer/song?singerid=${encodeURIComponent(
        singer.id
      )}&page=1&pagesize=20&sort=1`
    ),
    getJsonSafe(
      `http://mobilecdn.kugou.com/api/v3/singer/album?singerid=${encodeURIComponent(singer.id)}&page=1&pagesize=12`
    ),
  ]);

  const profile = normalizeArtistInfo(info?.data, singer.name);
  if (!profile) return null;
  profile.hotSongs = normalizeHotSongs(songs?.data?.info);
  profile.albums = normalizeAlbums(albums?.data?.info);
  return profile;
}

/** 酷狗专辑曲目（歌手页「专辑」页签使用） */
export async function fetchKugouAlbumTracks(
  albumId: string
): Promise<Array<{ id: string; name: string; duration: number; albumId: string; singer: string }>> {
  const id = String(albumId || "").trim();
  if (!id) return [];
  const data = await getJsonSafe(
    `http://mobilecdn.kugou.com/api/v3/album/song?albumid=${encodeURIComponent(id)}&page=1&pagesize=50&version=0`
  );
  const items = data?.data?.info;
  return normalizeAlbumTracks(items);
}

/** 规范化专辑曲目；字段名与搜索结果一致（hash/songname/duration/album_id） */
export function normalizeAlbumTracks(list: unknown) {
  const items = Array.isArray(list) ? list : [];
  return items
    .map((item: any) => ({
      id: String(item?.hash ?? "").trim(),
      name: String(item?.songname || item?.filename || "").trim(),
      duration: Number(item?.duration) || 0,
      albumId: String(item?.album_id ?? "").trim(),
      singer: String(item?.singername || "").trim(),
    }))
    .filter((song) => song.id && song.name);
}
