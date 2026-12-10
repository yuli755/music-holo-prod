import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";

const BASE = process.env.BASE || "http://127.0.0.1:3001";
async function json(route, payload) {
  const response = await fetch(BASE + route, {
    ...(payload ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) } : {}),
    signal: AbortSignal.timeout(25000),
  });
  const body = await response.json();
  assert(response.ok && body.success, `${route}: HTTP ${response.status} ${body.error || "失败"}`);
  return body;
}
const source = (await json("/api/sources")).data.find((item) => item.enabled);
assert(source && /3\.2\.23/.test(source.version), "当前生效源必须为星海 v3.2.23");
const search = await json("/api/music/search?platform=netease&keyword=" + encodeURIComponent("海阔天空 Beyond") + "&limit=5");
const track = search.data[0];
assert(track, "真实目录搜索没有返回曲目");
const musicInfo = {
  id: String(track.id), platform: "netease", name: track.name,
  artist: track.artist || (track.artists || []).map((item) => item.name).join(" / "),
  album: typeof track.album === "string" ? track.album : track.album?.name || "",
  duration: track.duration, picUrl: track.picUrl, nativeParams: track.nativeParams,
};
const [resolved, lyric, comments] = await Promise.all([
  json("/api/sources/resolve", {
    musicInfo, sourceId: source.id, sourceMode: "single", quality: "320k",
    publicFallback: false, crossPlatform: false,
  }),
  json("/api/music/lyric", { musicInfo }),
  json("/api/music/comments", { musicInfo, limit: 5 }),
]);
assert.equal(resolved.data.sourceId, source.id, "必须由新版星海本身返回结果");
assert(lyric.lyric.length > 20, "歌词为空");
assert(comments.total > 0 && comments.hot.length + comments.latest.length > 0, "评论为空");
const stream = await fetch(BASE + "/api/music/proxy?url=" + encodeURIComponent(resolved.data.url), {
  headers: { Range: "bytes=0-65535" }, signal: AbortSignal.timeout(15000),
});
const bytes = Buffer.from(await stream.arrayBuffer());
assert(stream.ok && bytes.length >= 4096, "音频代理读取失败");
const isMp3 = bytes.subarray(0, 3).toString() === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
const isFlac = bytes.subarray(0, 4).toString() === "fLaC";
assert(isMp3 || isFlac, "必须为真实 MP3/FLAC 文件头");
const result = {
  base: BASE, track: musicInfo.name, artist: musicInfo.artist,
  sourceId: source.id, sourceName: source.name, version: source.version,
  quality: resolved.data.quality, resolveMs: resolved.totalMs,
  upstreamHost: new URL(resolved.data.url).host,
  audioStatus: stream.status, audioBytes: bytes.length, audioType: stream.headers.get("content-type"),
  lyricChars: lyric.lyric.length, commentsTotal: comments.total,
  fallbackDisabled: true,
};
writeFileSync("artifacts/production-source-audio-verified.json", JSON.stringify(result, null, 2));
console.log("PASS 新版星海独立解析、真实音频文件头、歌词和评论");
console.log(JSON.stringify(result));
