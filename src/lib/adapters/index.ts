import type { RawPlatformTrack } from "@/types/music";
import { fetchRetry } from "@/lib/httpRetry";
import { recordDiagnostic } from "@/lib/diagnosticLedger";
import {
  loadHealth,
  orderEndpoints,
  recordOutcome,
  saveHealth,
  type HealthStore,
} from "@/lib/adapters/endpointHealth";

/**
 * 平台目录适配器（宿主能力，与音源脚本解耦）
 * 只负责实时获取：搜索结果、榜单、歌手、歌词、评论、平台原生歌曲 ID、封面与基础元数据。
 *
 * 重要原则：绝不返回伪造的回退曲目。
 * 旧版回退数据中的 ID 与标题不符（例如标注「起风了」的 ID 实际是 Billie Holiday 的歌），
 * 会导致“搜索到的歌”与“解析播放的歌”不一致。接口失败时只返回空结果并抛出可读原因。
 */

export interface ChartMeta {
  id: string;
  name: string;
  cover?: string;
  updateFrequency?: string;
  description?: string;
}

export interface CommentItem {
  id: string;
  user: string;
  avatar?: string;
  content: string;
  likedCount: number;
  time: number;
}

export interface ArtistAlbum {
  id: string;
  name: string;
  cover?: string;
  size?: number;
  publishTime?: number;
}

export interface ArtistProfile {
  id: string;
  name: string;
  avatar?: string;
  briefDesc?: string;
  musicSize?: number;
  albumSize?: number;
  hotSongs: RawPlatformTrack[];
  /** 歌手热门专辑（真实接口数据） */
  albums?: ArtistAlbum[];
}

export interface SquarePlaylist {
  id: string;
  name: string;
  cover: string;
  playCount: number;
  trackCount: number;
  creator: { nickname: string; avatar: string };
  description?: string;
  tags?: string[];
}

export interface SquareArtist {
  id: string;
  name: string;
  picUrl: string;
  musicSize: number;
  albumSize: number;
  alias?: string[];
}

export interface PlatformAdapter {
  /** 是否接入了真实公开目录 */
  catalog: boolean;
  search(keyword: string, page?: number, pageSize?: number): Promise<RawPlatformTrack[]>;
  getCharts(): Promise<ChartMeta[]>;
  getTopList(chartId?: string): Promise<RawPlatformTrack[]>;
  getLyric?(id: string): Promise<{ lyric: string; tlyric?: string; yrc?: string }>;
  getComments?(id: string, limit?: number): Promise<{ total: number; hot: CommentItem[]; latest: CommentItem[] }>;
  getArtist?(name: string): Promise<ArtistProfile | null>;
  getAlbumTracks?(albumId: string): Promise<RawPlatformTrack[]>;
  /** 歌单广场分页列表（App 端不能走 /api 路由，必须直连上游） */
  getPlaylistSquare?(cat: string, page?: number, limit?: number): Promise<{ total: number; playlists: SquarePlaylist[] }>;
  /** 歌手专区分页列表 */
  getArtistSquare?(category: string, page?: number, limit?: number): Promise<{ total: number; hasMore: boolean; artists: SquareArtist[] }>;
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

/* ======================================================================
 * 端点健康度（进程内 + localStorage 持久化）
 * ----------------------------------------------------------------------
 * 见 endpointHealth.ts 的说明：连续失败的端点会被排到候选末尾，
 * 避免每次请求都先撞一个已知挂掉的端点再等超时。
 * ==================================================================== */
let healthStore: HealthStore | null = null;

function getHealth(): HealthStore {
  if (!healthStore) healthStore = loadHealth();
  return healthStore;
}

function markHealth(endpointId: string, ok: boolean): void {
  const next = recordOutcome(getHealth(), endpointId, ok);
  healthStore = next;
  saveHealth(next);
}

interface EndpointSpec {
  id: string;
  url: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /**
   * 业务级校验：HTTP 200 但结构明显不对（被风控返回空壳 / 错误页 JSON）时
   * 视为该端点失败，继续尝试下一个。只校验「结构存在」，不校验条数 ——
   * 搜索确实可能没有结果，那不算失败。
   */
  validate?: (data: any) => boolean;
}

interface FetchJsonResult {
  data: any;
  status: number;
  ms: number;
}

/** 单次请求 + 解析，返回状态码与耗时供诊断账本记录 */
async function fetchJsonOnce(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 10000
): Promise<FetchJsonResult> {
  const started = Date.now();
  const res = await fetchRetry(
    url,
    {
      headers: { "User-Agent": UA, ...headers },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    },
    { label: "netease-json" }
  );
  const text = await res.text();
  const ms = Date.now() - started;
  if (!res.ok) {
    throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, ms });
  }
  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith("<")) {
    throw Object.assign(new Error("接口返回了非 JSON 页面"), { status: res.status, ms });
  }
  try {
    return { data: JSON.parse(trimmed), status: res.status, ms };
  } catch {
    throw Object.assign(new Error("响应不是合法 JSON"), { status: res.status, ms });
  }
}

async function getJson(url: string, headers: Record<string, string> = {}, timeoutMs = 10000): Promise<any> {
  return (await fetchJsonOnce(url, headers, timeoutMs)).data;
}

/**
 * 按健康度顺序尝试多个端点，第一个成功的胜出。
 *
 * - 每次尝试都写入诊断账本（scope=catalog），失败原因不丢；
 * - 全部失败时抛出一个包含各端点原因的聚合错误，供 UI 展示。
 */
export async function getJsonResilient(
  operation: string,
  endpoints: EndpointSpec[]
): Promise<any> {
  const ordered = orderEndpoints(endpoints, getHealth());
  const failures: string[] = [];
  for (const endpoint of ordered) {
    try {
      const result = await fetchJsonOnce(endpoint.url, endpoint.headers, endpoint.timeoutMs);
      if (endpoint.validate && !endpoint.validate(result.data)) {
        throw Object.assign(new Error("响应结构异常（疑似被风控）"), {
          status: result.status,
          ms: result.ms,
          businessFailure: true,
        });
      }
      markHealth(endpoint.id, true);
      recordDiagnostic({
        scope: "catalog",
        op: endpoint.id,
        ok: true,
        ms: result.ms,
        status: result.status,
      });
      return result.data;
    } catch (err: any) {
      const status = Number(err?.status) || undefined;
      const message = err?.message || String(err);
      markHealth(endpoint.id, false);
      recordDiagnostic({
        scope: "catalog",
        op: endpoint.id,
        ok: false,
        ms: Number(err?.ms) || 0,
        status,
        error: message,
      });
      failures.push(`${endpoint.id}: ${message}`);
    }
  }
  throw new Error(
    failures.length
      ? `${operation} 全部端点失败（${failures.join("；")}）`
      : `${operation} 没有可用端点`
  );
}

const https = (u?: string) => {
  const s = (u || "").trim();
  if (!s) return "";
  if (s.startsWith("//")) return `https:${s}`;
  return s.replace(/^http:\/\//i, "https://");
};

const stripTags = (s: string) => (s || "").replace(/<[^>]+>/g, "").trim();

/* ======================================================================
 * 网易云音乐
 * ==================================================================== */
/**
 * 网易云请求指纹。
 *
 * 只带 Referer 时，云搜接口在部分网络（尤其移动网络与海外出口）
 * 会被判成匿名爬虫，表现为间歇 460 / 空结果。补上网页版的身份标识
 * 后成功率明显更稳；`os=pc` 同时是歌词 yv=-1 逐字接口的最低要求。
 * 这里不带任何用户凭据，只是请求形态对齐。
 */
const NE_HEADERS = {
  Referer: "https://music.163.com/",
  Origin: "https://music.163.com",
  Cookie: "os=pc; appver=9.1.30",
};

export function mapNeteaseSong(song: any): RawPlatformTrack {
  const ar = song.ar || song.artists || [];
  const al = song.al || song.album || {};
  const pic = https(al.picUrl || al.blurPicUrl || "");
  const durMs = song.dt ?? song.duration ?? 0;
  return {
    id: String(song.id),
    platformId: "netease",
    name: song.name,
    artists: ar.map((a: any) => ({ id: String(a.id), name: a.name })),
    album: { id: String(al.id ?? ""), name: al.name || "", picUrl: pic },
    duration: Math.round(Number(durMs) / 1000),
    picUrl: pic,
    nativeParams: {
      songmid: String(song.id),
      albumId: String(al.id ?? ""),
      fee: song.fee,
      copyright: song.copyright,
    },
  };
}

export const NeteaseAdapter: PlatformAdapter = {
  catalog: true,

  async search(keyword, page = 1, pageSize = 20) {
    // 主备两个域名：music.163.com 与 interface3.music.163.com 由同一云搜服务提供，
    // 但接入线路不同。实测某一条被限流时另一条仍可用。
    const query = `s=${encodeURIComponent(keyword)}&type=1&offset=${
      (page - 1) * pageSize
    }&limit=${pageSize}`;
    const data = await getJsonResilient("网易云搜索", [
      { id: "netease.search.main", url: `https://music.163.com/api/cloudsearch/pc?${query}`, headers: NE_HEADERS },
      {
        id: "netease.search.interface3",
        url: `https://interface3.music.163.com/api/cloudsearch/pc?${query}`,
        headers: NE_HEADERS,
      },
    ]);
    return (data?.result?.songs || []).map(mapNeteaseSong);
  },

  async getCharts() {
    const data = await getJsonResilient("网易云榜单列表", [
      { id: "netease.charts.main", url: "https://music.163.com/api/toplist", headers: NE_HEADERS },
      { id: "netease.charts.interface3", url: "https://interface3.music.163.com/api/toplist", headers: NE_HEADERS },
    ]);
    return (data?.list || []).slice(0, 12).map((l: any) => ({
      id: String(l.id),
      name: l.name,
      cover: https(l.coverImgUrl),
      updateFrequency: l.updateFrequency,
      description: l.description,
    }));
  },

  async getTopList(chartId = "19723756") {
    const path = `api/playlist/detail?id=${chartId}`;
    const data = await getJsonResilient("网易云榜单曲目", [
      { id: "netease.toplist.main", url: `https://music.163.com/${path}`, headers: NE_HEADERS, timeoutMs: 15000 },
      { id: "netease.toplist.interface3", url: `https://interface3.music.163.com/${path}`, headers: NE_HEADERS, timeoutMs: 15000 },
    ]);
    const tracks = data?.result?.tracks || data?.playlist?.tracks || [];
    return tracks.slice(0, 50).map(mapNeteaseSong);
  },

  async getLyric(id) {
    // yv=-1 请求逐字歌词（yrc）：网易仅在带登录 Cookie 时才下发，
    // 拿不到时前端会退回「行时长线性估算」，因此这里请求失败也不影响主流程。
    const data = await getJson(
      `https://music.163.com/api/song/lyric?os=pc&id=${encodeURIComponent(id)}&lv=-1&kv=-1&tv=-1&yv=-1&ytv=-1`,
      NE_HEADERS
    );
    return {
      lyric: data?.lrc?.lyric || "",
      tlyric: data?.tlyric?.lyric || "",
      yrc: data?.yrc?.lyric || "",
    };
  },

  async getComments(id, limit = 20) {
    const data = await getJson(
      `https://music.163.com/api/v1/resource/comments/R_SO_4_${encodeURIComponent(id)}?limit=${limit}`,
      NE_HEADERS
    );
    const map = (c: any): CommentItem => ({
      id: String(c.commentId),
      user: c.user?.nickname || "网易云用户",
      avatar: https(c.user?.avatarUrl),
      content: c.content || "",
      likedCount: Number(c.likedCount || 0),
      time: Number(c.time || 0),
    });
    return {
      total: Number(data?.total || 0),
      hot: (data?.hotComments || []).map(map),
      latest: (data?.comments || []).map(map),
    };
  },

  async getArtist(name) {
    const search = await getJson(
      `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(name)}&type=100&limit=5`,
      NE_HEADERS
    );
    const list: any[] = search?.result?.artists || [];
    if (!list.length) return null;
    // 优先完全同名的歌手，避免把同音不同人的歌手混进来
    const exact = list.find((a) => (a.name || "").toLowerCase() === name.toLowerCase()) || list[0];
    const detail = await getJson(`https://music.163.com/api/artist/${exact.id}`, NE_HEADERS, 15000);
    const artist = detail?.artist || exact;
    // 专辑列表：独立请求，失败降级为空数组（不影响歌手页主体）
    let albums: ArtistAlbum[] = [];
    try {
      const albumsRes = await getJson(
        `https://music.163.com/api/artist/albums/${exact.id}?limit=30&offset=0&order=true`,
        NE_HEADERS,
        12000
      );
      const list: any[] = albumsRes?.hotAlbums || albumsRes?.albums || [];
      albums = list.slice(0, 24).map((a: any) => ({
        id: String(a.id),
        name: stripTags(a.name || ""),
        cover: https(a.picUrl || a.blurPicUrl || a.cover),
        size: Number(a.size || 0) || undefined,
        publishTime: Number(a.publishTime || a.pubtime || 0) || undefined,
      }));
    } catch {
      /* 专辑接口偶发失败：歌手页仍展示热门歌曲 */
    }
    return {
      id: String(artist.id),
      name: artist.name,
      avatar: https(artist.picUrl || artist.img1v1Url || exact.picUrl),
      briefDesc: artist.briefDesc || "",
      musicSize: artist.musicSize,
      albumSize: artist.albumSize,
      hotSongs: (detail?.hotSongs || []).slice(0, 50).map(mapNeteaseSong),
      albums,
    };
  },

  async getAlbumTracks(albumId) {
    // interface3 v1 端点：不带 Referer 可绕开网页端的验证墙（歌曲在顶层 songs 或 album.songs）
    const d = await getJson(`https://interface3.music.163.com/api/v1/album/${albumId}`, {}, 15000);
    const songs: any[] = d?.songs || d?.album?.songs || [];
    return songs.map(mapNeteaseSong);
  },

  async getPlaylistSquare(cat = "全部", page = 1, limit = 24) {
    const offset = (page - 1) * limit;
    const path = `api/playlist/list?cat=${encodeURIComponent(cat)}&order=hot&offset=${offset}&limit=${limit}`;
    const data = await getJsonResilient("网易云歌单广场", [
      { id: "netease.square.main", url: `https://music.163.com/${path}`, headers: NE_HEADERS, timeoutMs: 15000 },
      { id: "netease.square.interface3", url: `https://interface3.music.163.com/${path}`, headers: NE_HEADERS, timeoutMs: 15000 },
    ]);
    const playlists: SquarePlaylist[] = (data?.playlists || []).map((p: any) => ({
      id: String(p.id),
      name: p.name,
      cover: https(p.coverImgUrl),
      playCount: Number(p.playCount || 0),
      trackCount: Number(p.trackCount || 0),
      creator: {
        nickname: p.creator?.nickname || "音乐人",
        avatar: https(p.creator?.avatarUrl || ""),
      },
      description: p.description || "",
      tags: p.tags || [],
    }));
    return { total: Number(data?.total || playlists.length), playlists };
  },

  async getArtistSquare(category = "top", page = 1, limit = 24) {
    const offset = (page - 1) * limit;
    const path =
      category === "top"
        ? `api/artist/top?offset=${offset}&limit=${limit}`
        : `api/artist/list?categoryCode=${encodeURIComponent(category)}&offset=${offset}&limit=${limit}`;
    const data = await getJsonResilient("网易云歌手专区", [
      { id: "netease.artistSquare.main", url: `https://music.163.com/${path}`, headers: NE_HEADERS, timeoutMs: 15000 },
      { id: "netease.artistSquare.interface3", url: `https://interface3.music.163.com/${path}`, headers: NE_HEADERS, timeoutMs: 15000 },
    ]);
    const artists: SquareArtist[] = (data?.artists || []).map((a: any) => ({
      id: String(a.id),
      name: a.name,
      picUrl: https(a.picUrl || a.img1v1Url || ""),
      musicSize: Number(a.musicSize || 0),
      albumSize: Number(a.albumSize || 0),
      alias: a.alias || [],
    }));
    return {
      total: Number(data?.total || (data?.more ? page * limit + 60 : artists.length)),
      hasMore: !!data?.more,
      artists,
    };
  },
};

/* ======================================================================
 * QQ 音乐
 * ==================================================================== */
const QQ_HEADERS = { Referer: "https://y.qq.com/" };

function mapQQSong(song: any): RawPlatformTrack {
  const albummid = song.albummid || song.albumMid || "";
  const pic = albummid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albummid}.jpg` : "";
  const songmid = String(song.songmid || song.mid || "");
  return {
    id: String(song.songid || song.id || songmid),
    platformId: "qq",
    name: stripTags(song.songname || song.title || song.name || ""),
    artists: (song.singer || []).map((s: any) => ({ id: String(s.mid || s.id || ""), name: s.name })),
    album: { id: String(song.albumid || ""), name: stripTags(song.albumname || ""), picUrl: pic },
    duration: Number(song.interval || 0),
    picUrl: pic,
    nativeParams: {
      songmid,
      songId: String(song.songid || ""),
      albumId: String(song.albumid || ""),
      albumMid: albummid,
      albummid,
      strMediaMid: String(song.strMediaMid || songmid),
      media_mid: String(song.strMediaMid || songmid),
    },
  };
}

const QQ_CHARTS: ChartMeta[] = [
  { id: "26", name: "QQ 热歌榜", updateFrequency: "每周四更新" },
  { id: "27", name: "QQ 新歌榜", updateFrequency: "每天更新" },
  { id: "62", name: "QQ 飙升榜", updateFrequency: "每天更新" },
  { id: "4", name: "QQ 流行指数榜", updateFrequency: "每天更新" },
];

export const QQAdapter: PlatformAdapter = {
  catalog: true,

  async search(keyword, page = 1, pageSize = 20) {
    // 主备两个公开端点：c.y.qq.com 会间歇性 HTTP 500（限流），shc.y.qq.com 更稳定。
    // 健康度排序确保已知挂掉的端点被排到后面，不再每次都先撞一次 500。
    const w = encodeURIComponent(keyword);
    const hasSongList = (d: any) => Array.isArray(d?.data?.song?.list);
    const data = await getJsonResilient("QQ 音乐搜索", [
      {
        id: "qq.search.shc",
        url: `https://shc.y.qq.com/soso/fcgi-bin/search_for_qq_cp?w=${w}&format=json&p=${page}&n=${pageSize}`,
        headers: QQ_HEADERS,
        validate: hasSongList,
      },
      {
        id: "qq.search.c",
        url: `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?p=${page}&n=${pageSize}&w=${w}&format=json`,
        headers: QQ_HEADERS,
        validate: hasSongList,
      },
    ]);
    return (data?.data?.song?.list || []).map(mapQQSong);
  },

  async getCharts() {
    return QQ_CHARTS;
  },

  async getTopList(chartId = "26") {
    const data = await getJson(
      `https://c.y.qq.com/v8/fcg-bin/fcg_v8_toplist_cp.fcg?topid=${chartId}&format=json&type=top&song_begin=0&song_num=50`,
      QQ_HEADERS,
      15000
    );
    return (data?.songlist || []).map((x: any) => mapQQSong(x.data || x));
  },
};

/* ======================================================================
 * 酷狗音乐（移动端公开接口，返回真实 hash）
 * ==================================================================== */
function kugouCover(x: any): string {
  const raw = x?.trans_param?.union_cover || x?.album_sizable_cover || x?.img || "";
  return https(String(raw).replace("{size}", "240"));
}

function mapKugouSong(x: any): RawPlatformTrack {
  // 榜单接口的歌手只在 filename 中：「歌手 - 歌名」（songname 存在但 singername 缺失）
  let name = stripTags(x.songname || "");
  let singer = stripTags(x.singername || "");
  if (x.filename && (!name || !singer)) {
    const parts = String(x.filename).split(" - ");
    if (!singer && parts.length > 1) singer = stripTags(parts[0]);
    if (!name) name = stripTags(parts.length > 1 ? parts.slice(1).join(" - ") : parts[0]);
  }
  const hash = String(x.hash || "").toUpperCase();
  const pic = kugouCover(x);
  return {
    id: hash,
    platformId: "kugou",
    name: name || "未知曲目",
    artists: singer.split(/、|,|，|&/).map((s) => ({ name: s.trim() })).filter((a) => a.name),
    // remark 是榜单备注（如「未完成」），不是专辑名，不能混用
    album: { id: String(x.album_id || ""), name: stripTags(x.album_name || ""), picUrl: pic },
    duration: Number(x.duration || 0),
    picUrl: pic,
    nativeParams: {
      hash,
      hash128: hash,
      hash320: String(x["320hash"] || "").toUpperCase(),
      hashFlac: String(x.sqhash || "").toUpperCase(),
      albumId: String(x.album_id || ""),
      songmid: hash,
    },
  };
}

const KUGOU_CHARTS: ChartMeta[] = [
  { id: "8888", name: "酷狗 TOP500", updateFrequency: "每天更新" },
  { id: "6666", name: "酷狗飙升榜", updateFrequency: "每天更新" },
  { id: "31308", name: "酷狗新歌榜", updateFrequency: "每天更新" },
];

export const KugouAdapter: PlatformAdapter = {
  catalog: true,

  async search(keyword, page = 1, pageSize = 20) {
    const query = `format=json&keyword=${encodeURIComponent(keyword)}&page=${page}&pagesize=${pageSize}&showtype=1`;
    const data = await getJsonResilient("酷狗搜索", [
      { id: "kugou.search.mobile", url: `http://mobilecdn.kugou.com/api/v3/search/song?${query}` },
      { id: "kugou.search.mobilebj", url: `http://mobilecdnbj.kugou.com/api/v3/search/song?${query}` },
    ]);
    return (data?.data?.info || []).map(mapKugouSong);
  },

  async getCharts() {
    return KUGOU_CHARTS;
  },

  async getTopList(chartId = "8888") {
    const query = `rankid=${chartId}&page=1&pagesize=50`;
    const data = await getJsonResilient("酷狗榜单曲目", [
      { id: "kugou.rank.mobile", url: `http://mobilecdnbj.kugou.com/api/v3/rank/song?${query}`, timeoutMs: 15000 },
      { id: "kugou.rank.main", url: `http://mobilecdn.kugou.com/api/v3/rank/song?${query}`, timeoutMs: 15000 },
    ]);
    return (data?.data?.info || []).map(mapKugouSong);
  },
};

/* ======================================================================
 * 尚未接入真实公开目录的平台：如实返回空，不再伪造
 * ==================================================================== */
function unavailable(platformName: string): PlatformAdapter {
  return {
    catalog: false,
    async search() {
      throw new Error(`${platformName} 公开目录接口暂不可用（需签名鉴权），未返回结果`);
    },
    async getCharts() {
      return [];
    },
    async getTopList() {
      throw new Error(`${platformName} 榜单暂未接入真实公开接口`);
    },
  };
}

/* ======================================================================
 * 酷我音乐（search.kuwo.cn 公开接口：搜索 + st=888 实时热歌榜）
 * ==================================================================== */
function mapKuwoSong(x: any): RawPlatformTrack {
  const clean = (s: any) => String(s ?? "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  const name = clean(x.NAME || x.fileName || "");
  const rid = String(x.MUSICRID || "").replace(/^MUSIC_/, "");
  let pic =
    x.TRANS_PARAM?.union_cover?.replace("{size}", "300") ||
    x.album_sizable_cover?.replace("{size}", "300") ||
    "";
  if (!pic && x.web_albumpic_short) {
    pic = `https://img1.kuwo.cn/star/albumcover/${String(x.web_albumpic_short).replace(/^120\//, "300/")}`;
  }
  if (!pic && x.web_artistpic_short) {
    pic = `https://img1.kuwo.cn/star/starheads/${String(x.web_artistpic_short).replace(/^120\//, "300/")}`;
  }
  if (!pic && x.MVPIC) {
    pic = `https://img1.kuwo.cn/star/albumcover/${x.MVPIC}`;
  }
  return {
    id: rid,
    platformId: "kuwo",
    name: name || "未知曲目",
    artists: clean(x.ARTIST || x.singerName)
      ? clean(x.ARTIST || x.singerName).split(/[、,，]/).map((s: string) => ({ name: s }))
      : [],
    album: { id: String(x.ALBUMID || ""), name: clean(x.ALBUM || x.albumName || ""), picUrl: pic },
    duration: Number(x.DURATION || x.duration || 0),
    picUrl: pic,
    nativeParams: {
      rid,
      songmid: rid,
      albumId: String(x.ALBUMID || ""),
      songId: String(x.DC_TARGETID || rid),
    },
  };
}

const KUWO_HEADERS = { "User-Agent": UA };

/**
 * 酷我接口返回单引号 JSON，不能复用通用解析器。
 * 这里对「协议」做双端点降级：个别网络下 http 出口被劫持到广告页，
 * https 则正常；反过来也有环境 https 握手失败。
 */
const kuwoR = async (query: string, pageSize: number) => {
  const path = `r.s?${query}&pn=0&rn=${pageSize}&ft=music&itemset=web_2013&client=kt&rformat=json&encoding=utf8`;
  const endpoints = [
    { id: "kuwo.search.https", url: `https://search.kuwo.cn/${path}` },
    { id: "kuwo.search.http", url: `http://search.kuwo.cn/${path}` },
  ];
  const failures: string[] = [];
  for (const endpoint of orderEndpoints(endpoints, getHealth())) {
    const started = Date.now();
    try {
      const res = await fetchRetry(
        endpoint.url,
        { ...KUWO_HEADERS, cache: "no-store", signal: AbortSignal.timeout(10000) },
        { label: "kuwo" }
      );
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text.replace(/'/g, '"'));
      } catch {
        throw new Error("酷我接口返回非 JSON（接口可能限流）");
      }
      const list = (json.abslist || []) as any[];
      markHealth(endpoint.id, true);
      recordDiagnostic({ scope: "catalog", op: endpoint.id, ok: true, ms: Date.now() - started, status: res.status });
      return list;
    } catch (err: any) {
      const status = Number(err?.status) || undefined;
      markHealth(endpoint.id, false);
      recordDiagnostic({
        scope: "catalog",
        op: endpoint.id,
        ok: false,
        ms: Date.now() - started,
        status,
        error: err?.message || String(err),
      });
      failures.push(`${endpoint.id}: ${err?.message || err}`);
    }
  }
  throw new Error(`酷我搜索全部端点失败（${failures.join("；")}）`);
};

const KUWO_CHARTS: ChartMeta[] = [
  { id: "888", name: "酷我热歌榜", updateFrequency: "实时更新" },
];

export const KuwoAdapter: PlatformAdapter = {
  catalog: true,

  async search(keyword, _page = 1, pageSize = 20) {
    const list = await kuwoR(`all=${encodeURIComponent(keyword)}`, pageSize);
    return list.map(mapKuwoSong);
  },

  async getCharts() {
    return KUWO_CHARTS;
  },

  async getTopList(chartId = "888") {
    // st=888 为酷我实时热歌榜（关键词参数被忽略，返回真实榜单）
    const list = await kuwoR(`st=${chartId}&all=热歌`, 50);
    return list.map(mapKuwoSong);
  },
};

export const MiguAdapter = unavailable("咪咕音乐");
export const BilibiliAdapter = unavailable("哔哩哔哩");
export const QsAdapter = unavailable("汽水音乐");

export const PLATFORM_ADAPTERS: Record<string, PlatformAdapter> = {
  netease: NeteaseAdapter,
  qq: QQAdapter,
  kugou: KugouAdapter,
  kuwo: KuwoAdapter,
  migu: MiguAdapter,
  bilibili: BilibiliAdapter,
  qs: QsAdapter,
};

export const CATALOG_PLATFORMS = Object.entries(PLATFORM_ADAPTERS)
  .filter(([, a]) => a.catalog)
  .map(([id]) => id);
