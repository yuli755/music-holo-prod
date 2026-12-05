/**
 * 解析矩阵探针
 * ------------------------------------------------------------------
 * 验证「歌曲资料 → 可播放直链」这条链路在真实网络下能不能走通：
 *   1. 网易云样本曲目 → 三个公开通道（enhance / 星海 / GD）逐个尝试，
 *      对每条直链做 Range 探针 + 内容类型/体积检查；
 *   2. QQ 样本曲目 → 按歌名在网易云目录匹配（跨平台换源的判定依据），
 *      报告是否找到候选及得分线索。
 *
 * 用法：node quality-verification/verify/probe-resolve-matrix.mjs [rounds]
 * 输出：reports/resolve-matrix-<时间戳>.json + 控制台汇总
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROUNDS = Math.max(1, Number(process.argv[2] || "1") || 1);
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";
const KEYWORD = process.argv[3] || "周杰伦";

const fetchJson = async (url, headers = {}, timeoutMs = 12_000) => {
  const res = await fetch(url, { headers: { "User-Agent": UA, ...headers }, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  const trimmed = text.trim();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (!trimmed || trimmed.startsWith("<")) throw new Error("非 JSON 响应");
  try {
    return JSON.parse(trimmed);
  } catch {
    return JSON.parse(trimmed.replace(/'/g, '"'));
  }
};

/** 音频探针：Range 取前 2KB，确认是音频且拿到总长 */
async function probeAudio(url, timeoutMs = 8000) {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Range: "bytes=0-2047" },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "follow",
    });
    const contentType = res.headers.get("content-type") || "";
    const range = res.headers.get("content-range") || "";
    const total = Number((range.match(/\/(\d+)\s*$/) || [])[1] || res.headers.get("content-length") || 0);
    if (!res.ok && res.status !== 206) return { ok: false, reason: `HTTP ${res.status}` };
    if (/text\/html|application\/json|text\/plain/i.test(contentType) && !/audio|octet-stream/i.test(contentType)) {
      return { ok: false, reason: `非音频（${contentType}）` };
    }
    if (!/audio|octet-stream|mpeg|flac|mp4|aac|ogg/i.test(contentType) && total <= 4096) {
      return { ok: false, reason: "无法确认音频类型" };
    }
    return { ok: true, contentType, contentTypeLength: total };
  } catch (err) {
    return { ok: false, reason: err?.name === "AbortError" ? "探针超时" : String(err?.message || err) };
  }
}

/** 体积 ↔ 时长粗校验（CBR MP3，±35%）；FLAC/未知放行 */
function sizeMatches(total, url, expectedSec, contentType) {
  if (!total || total < 50_000 || !expectedSec || expectedSec < 30) return true;
  const path = url.split("?")[0].toLowerCase();
  const isMp3 = path.endsWith(".mp3") || /mpeg/i.test(contentType || "");
  if (!isMp3) return true;
  return [96, 128, 192, 320].some((kbps) => Math.abs(total / (kbps * 125) - expectedSec) / expectedSec <= 0.35);
}

const enhance = async (id) => {
  const json = await fetchJson("https://music.163.com/api/song/enhance/player/url", {
    method: "POST",
    headers: { Referer: "https://music.163.com/", "Content-Type": "application/x-www-form-urlencoded" },
    body: `ids=[${encodeURIComponent(id)}]&br=320000`,
  }, 12_000).catch(() => null);
  const url = json?.data?.[0]?.url;
  return url ? { channel: "enhance", url } : null;
};

const xinghai = async (track) => {
  const mm = String(Math.floor((track.duration || 0) / 60)).padStart(2, "0");
  const ss = String(Math.floor((track.duration || 0) % 60)).padStart(2, "0");
  const qs = new URLSearchParams({
    source: "wy",
    name: track.name,
    singer: track.artist,
    songmid: track.id,
    interval: `${mm}:${ss}`,
    albumName: track.album || "",
    quality: "320k",
  });
  const json = await fetchJson(`https://yy.zddyr.top/lx/api/?${qs}`, { "User-Agent": "lx-music-desktop" }, 15_000).catch(() => null);
  return json?.code === 200 && json.url ? { channel: "星海", url: json.url } : null;
};

const gd = async (id) => {
  for (const br of [740, 320, 999]) {
    const json = await fetchJson(`https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=${encodeURIComponent(id)}&br=${br}`).catch(() => null);
    if (json?.url) return { channel: `GD(br=${br})`, url: json.url };
  }
  return null;
};

async function resolveNeteaseTrack(track) {
  const attempts = [];
  for (const [label, fn] of [
    ["enhance", () => enhance(track.id)],
    ["星海", () => xinghai(track)],
    ["GD", () => gd(track.id)],
  ]) {
    const started = Date.now();
    let got = null;
    try {
      got = await fn();
    } catch (err) {
      attempts.push({ channel: label, ok: false, ms: Date.now() - started, reason: String(err?.message || err) });
      continue;
    }
    if (!got) {
      attempts.push({ channel: label, ok: false, ms: Date.now() - started, reason: "无直链" });
      continue;
    }
    const check = await probeAudio(got.url);
    const sizeOk = check.ok ? sizeMatches(check.contentTypeLength, got.url, track.duration, check.contentType) : false;
    attempts.push({
      channel: label,
      ok: check.ok && sizeOk,
      ms: Date.now() - started,
      reason: check.ok ? (sizeOk ? undefined : "体积与时长不符") : check.reason,
    });
    if (check.ok && sizeOk) break;
  }
  return { track: `${track.name} - ${track.artist}`, ok: attempts.some((a) => a.ok), attempts };
}

async function searchNetease(keyword, limit = 5) {
  const data = await fetchJson(
    `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(keyword)}&type=1&offset=0&limit=${limit}`,
    { Referer: "https://music.163.com/" }
  );
  return (data?.result?.songs || []).map((s) => ({
    id: String(s.id),
    name: s.name,
    artist: (s.ar || []).map((a) => a.name).join("/"),
    album: s.al?.name || "",
    duration: Math.round(Number(s.dt) / 1000),
  }));
}

async function searchQQ(keyword, limit = 3) {
  const data = await fetchJson(
    `https://shc.y.qq.com/soso/fcgi-bin/search_for_qq_cp?w=${encodeURIComponent(keyword)}&format=json&p=1&n=${limit}`,
    { Referer: "https://y.qq.com/" }
  );
  return (data?.data?.song?.list || []).map((s) => ({
    name: s.songname,
    artist: (s.singer || []).map((x) => x.name).join("/"),
    duration: Number(s.interval) || 0,
  }));
}

const normalize = (s) => String(s || "").toLowerCase().replace(/[（(【\[].*?[）)】\]]/g, "").replace(/[\s\-_·,，.。!！?？'"“”‘’:：;；/\\|]/g, "").trim();

const reports = [];
for (let round = 1; round <= ROUNDS; round++) {
  const neteaseTracks = (await searchNetease(KEYWORD, 3)).filter((t) => t.duration > 0);
  for (const track of neteaseTracks) {
    reports.push({ round, platform: "netease", ...(await resolveNeteaseTrack(track)) });
  }

  const qqTracks = await searchQQ(KEYWORD, 2).catch(() => []);
  for (const qq of qqTracks) {
    const candidates = await searchNetease(qq.name, 5).catch(() => []);
    const title = normalize(qq.name);
    const hit = candidates.find((c) => {
      const sameTitle = normalize(c.name) === title || normalize(c.name).includes(title) || title.includes(normalize(c.name));
      const artistOverlap = qq.artist.split("/").some((a) => c.artist.includes(a.trim()) && a.trim());
      return sameTitle && artistOverlap;
    });
    reports.push({
      round,
      platform: "qq",
      track: `${qq.name} - ${qq.artist}`,
      ok: !!hit,
      crossPlatform: hit ? `网易云匹配「${hit.name} - ${hit.artist}」` : `未匹配（候选 ${candidates.length} 条）`,
      attempts: [],
    });
  }
}

const rows = reports.map((r) => ({
  round: r.round,
  platform: r.platform,
  track: r.track,
  ok: r.ok ? "PASS" : "FAIL",
  detail:
    r.platform === "qq"
      ? r.crossPlatform
      : r.attempts.map((a) => `${a.channel}:${a.ok ? "ok" : a.reason}`).join(" | "),
}));
console.table(rows);

const neteasePass = reports.filter((r) => r.platform === "netease");
const qqPass = reports.filter((r) => r.platform === "qq");
const summary = {
  netease: `${neteasePass.filter((r) => r.ok).length}/${neteasePass.length}`,
  qqCrossPlatform: `${qqPass.filter((r) => r.ok).length}/${qqPass.length}`,
};

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, "reports");
mkdirSync(dir, { recursive: true });
const file = join(dir, `resolve-matrix-${Date.now()}.json`);
writeFileSync(
  file,
  JSON.stringify({ startedAt: new Date().toISOString(), keyword: KEYWORD, rounds: ROUNDS, summary, reports }, null, 2),
  "utf8"
);
console.log(summary);
console.log(`报告已写入: ${file}`);

const anyFail = neteasePass.length === 0 || qqPass.length === 0 || rows.some((r) => r.ok === "FAIL");
process.exit(anyFail ? 1 : 0);
