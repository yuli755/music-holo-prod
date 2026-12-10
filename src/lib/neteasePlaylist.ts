/**
 * 网易云歌单抓取（服务端共享工具）
 * ------------------------------------------------------------------
 * 为什么需要单独一层：歌单导入、歌单广场详情都要「拿歌单 → 拿全曲目 → 映射成统一曲目」，
 * 而网易云在 2024–2025 年间下线了旧的 `/api/playlist/detail`（返回 `{"code":20001}`），
 * 同时新旧接口的字段命名不一致（新接口 `ar/al/dt`，旧接口 `artists/album/duration`）。
 * 把「接口选型 + 短链解析 + 字段兼容」全部收敛在这里，避免每个路由各写一份再各自踩坑。
 *
 * 接口选型（均已实测）：
 *   歌单详情：GET https://music.163.com/api/v6/playlist/detail?id=<id>
 *             → 旧 `/api/playlist/detail` 已下线（code 20001）
 *             → 注意：该接口只返回前若干首 `tracks`，完整曲目必须按 `trackIds` 补
 *   曲目批量：GET https://music.163.com/api/v3/song/detail?c=[{"id":1},{"id":2}]
 *             → 旧 `/api/song/detail?ids=[...]` 仍可用但返回旧字段（artists/album/duration）
 */

import { mapNeteaseSong } from "@/lib/adapters";
import type { RawPlatformTrack } from "@/types/music";
import { fetchRetry } from "@/lib/httpRetry";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const NE_HEADERS: Record<string, string> = {
  "User-Agent": UA,
  Referer: "https://music.163.com/",
};

/** 曲目批量接口单次上限（网易云对 id 数量有长度限制） */
const SONG_DETAIL_BATCH = 50;
/** 短链解析的最大跳转层数，防止重定向环 */
const MAX_REDIRECT_HOPS = 5;

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const httpUrl = (s: string | null | undefined): string => {
  if (!s) return "";
  if (s.startsWith("//")) return `https:${s}`;
  return s.replace(/^http:\/\//i, "https://");
};

/** 带超时的 JSON GET（网易云接口返回非 JSON 时给出可读错误） */
export async function getJson(url: string, timeoutMs = 15000): Promise<any> {
  const res = await fetchRetry(
    url,
    {
      headers: NE_HEADERS,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    },
    { label: "netease-playlist" }
  );
  if (!res.ok) throw new Error(`网易接口 HTTP ${res.status}`);
  const text = (await res.text()).trim();
  if (!text || text.startsWith("<")) throw new Error("网易接口返回了非 JSON 页面");
  return JSON.parse(text);
}

/* ======================================================================
 * 1) 入参解析：纯数字 ID / 分享文案 / 各种分享链接（含 163cn.tv 短链）
 * ==================================================================== */

/**
 * 把用户粘贴的内容解析成歌单 ID。
 * 支持：
 *   - `4899821900`                                  纯数字 ID
 *   - `https://music.163.com/playlist?id=4899821900` 标准链接
 *   - `https://music.163.com/m/playlist?id=...`      移动端链接
 *   - `分享@网易云音乐 https://music.163.com/playlist?id=...` 复制来的分享文案
 *   - `https://163cn.tv/biKHpbMk`                    短链（先用 HEAD 取 Location 再抽 ID）
 *   - `分享自网易云音乐《我喜欢的音乐》: https://163cn.tv/xxx` 带短链的分享文案
 */
export async function resolveNeteasePlaylistId(raw: string): Promise<string> {
  const input = String(raw ?? "").trim();
  if (!input) return "";

  // 1) 直接从文本里抠 URL —— 分享文案通常前后还有中文和表情
  const urlMatch = input.match(/https?:\/\/[^\s"'，。、）)】]+/i);
  const firstUrl = urlMatch ? urlMatch[0] : "";

  // 2) 纯数字 ID 优先（最快的路径）
  const digitsOnly = input.replace(/\s/g, "");
  if (/^\d{5,}$/.test(digitsOnly)) return digitsOnly;
  // 形如 "4899821900 我喜欢的音乐" 的输入：取开头的长数字
  const leadingDigits = input.match(/^\s*(\d{5,})\b/);
  if (leadingDigits) return leadingDigits[1];

  // 3) 链接里直接带 id 的（含 `?id=`、`&id=`、`#/playlist?id=`）
  const allText = firstUrl || input;
  const idParam = allText.match(/[?&#]id=(\d+)/i) || allText.match(/\bid=(\d+)/i);
  if (idParam) return idParam[1];

  // 4) 路径型：/playlist/4899821900
  const pathId = allText.match(/\/playlist\/(\d+)/i);
  if (pathId) return pathId[1];

  // 5) 短链兜底：跟随跳转，从最终 URL 上抽 id
  if (firstUrl) {
    const hopUrl = await followShortLink(firstUrl);
    if (hopUrl) {
      const hopId = hopUrl.match(/[?&#]id=(\d+)/i) || hopUrl.match(/\/playlist\/(\d+)/i);
      if (hopId) return hopId[1];
    }
  }

  // 6) 整段文本里散落的 `id=数字`
  const looseId = input.match(/id=(\d+)/i);
  return looseId ? looseId[1] : "";
}

/**
 * 输入里是否含 http(s) 链接。
 * 用于把两类失败区分开：
 *   - 没贴链接 → 输入格式问题（400 无法识别）
 *   - 贴了链接但解析不出 ID → 大概率短链跳转遇到网络故障（提示重试）
 */
export function inputContainsUrl(raw: string): boolean {
  return /https?:\/\//i.test(String(raw ?? ""));
}

/**
 * 跟随短链取最终 URL。
 * 优先 HEAD（省流量），部分服务不接受 HEAD 时回退 GET（只读响应头，不下载正文）。
 * 用 `redirect: "manual"` 手动逐跳，避免被带到站外时读取正文。
 *
 * 必须走 fetchRetry：App 内页面在 WebView 里，原生 fetch 请求外部域名会被
 * CORS 拦截，歌单导入会直接失败；fetchRetry 在原生环境自动改用 CapacitorHttp。
 * CapacitorHttp 默认不自动跟随重定向，同样能拿到 3xx 与 Location 头。
 */
async function followShortLink(startUrl: string, maxHops = MAX_REDIRECT_HOPS): Promise<string> {
  let current = startUrl;
  for (let hop = 0; hop < maxHops; hop++) {
    let next = "";
    for (const method of ["HEAD", "GET"] as const) {
      try {
        const res = await fetchRetry(
          current,
          {
            method,
            redirect: "manual",
            cache: "no-store",
            headers: NE_HEADERS,
            signal: AbortSignal.timeout(10000),
          },
          { attempts: 2, baseDelayMs: 200, label: "playlist-shortlink" }
        );
        const location = res.headers.get("location");
        if (location) {
          next = new URL(location, current).toString();
          break;
        }
        // 没有 Location：说明已经在最终地址上
        if (res.status === 200) return current;
      } catch {
        // 换下一个方法/下一跳
      }
    }
    if (!next) return current;
    current = next;
  }
  return current;
}

/* ======================================================================
 * 2) 歌单详情
 * ==================================================================== */

export interface NeteasePlaylistMeta {
  id: string;
  name: string;
  cover: string | null;
  description: string | null;
  trackCount: number;
  /** 完整曲目 ID 顺序（用于分批补齐） */
  trackIds: number[];
  /** 详情接口顺带返回的少量曲目（可能为空） */
  inlineTracks: any[];
  playCount?: number;
  tags: string[];
  creator: { nickname: string; avatar: string };
}

/** 拉取歌单元信息 + trackIds（不做曲目补齐） */
export async function fetchNeteasePlaylistMeta(playlistId: string): Promise<NeteasePlaylistMeta | null> {
  const detail = await getJson(
    `https://music.163.com/api/v6/playlist/detail?id=${encodeURIComponent(playlistId)}`
  );
  const pl = detail?.playlist ?? detail?.result;
  if (!pl?.name) return null;

  const trackIds: number[] = Array.isArray(pl.trackIds)
    ? pl.trackIds.map((t: any) => Number(t?.id)).filter((n: number) => Number.isFinite(n) && n > 0)
    : [];

  return {
    id: String(pl.id ?? playlistId),
    name: String(pl.name),
    cover: httpUrl(pl.coverImgUrl) || null,
    description: pl.description ? String(pl.description) : null,
    trackCount: Number(pl.trackCount ?? trackIds.length) || trackIds.length,
    trackIds,
    inlineTracks: Array.isArray(pl.tracks) ? pl.tracks : [],
    playCount: pl.playCount,
    tags: Array.isArray(pl.tags) ? pl.tags : [],
    creator: {
      nickname: pl.creator?.nickname || "网易云音乐",
      avatar: httpUrl(pl.creator?.avatarUrl),
    },
  };
}

/* ======================================================================
 * 3) 曲目补齐
 * ==================================================================== */

/** 按 ID 分批拉取曲目原始数据（v3 接口，返回 ar/al/dt 新字段） */
async function fetchSongsByIds(ids: number[]): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += SONG_DETAIL_BATCH) {
    const batch = ids.slice(i, i + SONG_DETAIL_BATCH);
    const c = encodeURIComponent(JSON.stringify(batch.map((id) => ({ id }))));
    const data = await getJson(`https://music.163.com/api/v3/song/detail?c=${c}`);
    if (Array.isArray(data?.songs)) out.push(...data.songs);
  }
  return out;
}

/**
 * 兼容旧字段：把 `artists/album/duration` 形态的曲目补成 `ar/al/dt` 形态，
 * 保证 mapNeteaseSong 不会产出「空歌手 + 0 时长」的坏数据。
 */
function normalizeSongShape(song: any): any {
  if (!song || typeof song !== "object") return song;
  const fixed: any = { ...song };
  if (!fixed.ar && Array.isArray(fixed.artists)) {
    fixed.ar = fixed.artists.map((a: any) => ({ id: a?.id, name: a?.name }));
  }
  if (!fixed.al && fixed.album) {
    fixed.al = {
      id: fixed.album.id,
      name: fixed.album.name,
      picUrl: fixed.album.picUrl ?? fixed.album.blurPicUrl,
    };
  }
  if (fixed.dt == null && fixed.duration != null) fixed.dt = fixed.duration;
  return fixed;
}

/**
 * 拉取歌单完整曲目快照（按 trackIds 顺序），最多 limit 首。
 * 详情接口自带的 inlineTracks 先按 ID 建索引复用，缺的部分再分批补。
 */
export async function fetchNeteasePlaylistTracks(
  meta: Pick<NeteasePlaylistMeta, "trackIds" | "inlineTracks">,
  limit: number
): Promise<RawPlatformTrack[]> {
  const ids = meta.trackIds.slice(0, Math.max(0, limit));
  if (!ids.length) {
    // 没有 trackIds（极少数情况）：退回详情自带的曲目
    return meta.inlineTracks.slice(0, Math.max(0, limit)).map((t) => mapNeteaseSong(normalizeSongShape(t)));
  }

  const byId = new Map<number, any>();
  for (const t of meta.inlineTracks) {
    const n = Number(t?.id);
    if (Number.isFinite(n)) byId.set(n, t);
  }

  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) {
    for (const song of await fetchSongsByIds(missing)) {
      const n = Number(song?.id);
      if (Number.isFinite(n)) byId.set(n, song);
    }
  }

  return ids
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((song) => mapNeteaseSong(normalizeSongShape(song)));
}

export { errorMessage };
