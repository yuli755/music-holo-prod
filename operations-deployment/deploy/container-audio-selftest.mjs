// 端到端音频链路自测：搜索 → 解析 → 代理流（Range）
// 用法（容器内）：docker exec music-aggregator-app node /tmp/container-audio-selftest.mjs
const BASE = "http://127.0.0.1:3000";

async function getJson(url, init) {
  const r = await fetch(url, init);
  const text = await r.text();
  if (!r.ok) throw new Error(`${url} -> HTTP ${r.status} ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

const q = encodeURIComponent("晴天 周杰伦");
const search = await getJson(`${BASE}/api/music/search?platform=netease&keyword=${q}&limit=5`);
const track = (search.data || []).find((t) => (t.artists || []).some((a) => a.name === "周杰伦")) || search.data[0];
if (!track) throw new Error("搜索没有返回任何曲目");
console.log(`[1/3] 搜索 OK: ${track.name} - ${(track.artists || []).map((a) => a.name).join("/")} (id=${track.id})`);

const musicInfo = {
  platform: "netease",
  id: track.id,
  name: track.name,
  artist: (track.artists || []).map((a) => a.name).join(" / "),
  artists: track.artists,
  album: typeof track.album === "string" ? track.album : track.album?.name || "",
  duration: track.duration,
  picUrl: track.picUrl,
  nativeParams: track.nativeParams,
};

const resolved = await getJson(`${BASE}/api/sources/resolve`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ musicInfo, sourceMode: "auto", quality: "320k", publicFallback: true }),
});
if (!resolved.success || !resolved.data?.url) {
  throw new Error(`解析失败: ${JSON.stringify(resolved).slice(0, 400)}`);
}
const audioUrl = resolved.data.url;
console.log(`[2/3] 解析 OK: ${new URL(audioUrl).protocol}//${new URL(audioUrl).host} (source=${resolved.data.source || "?"})`);

// 走应用自己的同源代理，模拟真实播放器的取流方式
const t0 = Date.now();
const pr = await fetch(`${BASE}/api/music/proxy?url=${encodeURIComponent(audioUrl)}`, {
  headers: { Range: "bytes=0-131071" },
});
const buf = Buffer.from(await pr.arrayBuffer());
console.log(
  `[3/3] 代理 ${pr.ok ? "OK" : "FAIL"}: HTTP ${pr.status} ${buf.length}B ${Date.now() - t0}ms ` +
    `type=${pr.headers.get("content-type")} range=${pr.headers.get("content-range") || "-"}`
);
if (!pr.ok || buf.length < 4096) {
  throw new Error("音频代理返回异常");
}
// MP3/FLAC 头部粗校验，确认拿到的是真音频而不是错误页
const head = buf.subarray(0, 4).toString("hex");
const isMp3 = head.startsWith("494433") || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
const isFlac = buf.subarray(0, 4).toString("ascii") === "fLaC";
console.log(`      音频头: ${head} (mp3=${isMp3} flac=${isFlac})`);
if (!isMp3 && !isFlac) throw new Error("拿到的不是音频数据");
console.log("ALL_OK");
