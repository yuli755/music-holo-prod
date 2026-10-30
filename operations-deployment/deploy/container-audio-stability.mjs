// 音频取流稳定性压测：判断「卡顿」到底出在解析还是取流
// 用法：docker exec music-aggregator-app node /tmp/container-audio-stability.mjs
const BASE = "http://127.0.0.1:3000";

async function getJson(url, init) {
  const r = await fetch(url, init);
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status} ${text.slice(0, 150)}`);
  return JSON.parse(text);
}

const q = encodeURIComponent("晴天 周杰伦");
const search = await getJson(`${BASE}/api/music/search?platform=netease&keyword=${q}&limit=3`);
const track = search.data[0];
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

/* ---------- 第一项：解析接口连击 ---------- */
const resolveTimes = [];
let resolveFail = 0;
for (let i = 0; i < 6; i++) {
  const t0 = Date.now();
  try {
    const r = await getJson(`${BASE}/api/sources/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ musicInfo, sourceMode: "auto", quality: "320k", publicFallback: true }),
    });
    if (!r.success) throw new Error("unsuccessful");
    resolveTimes.push(Date.now() - t0);
  } catch {
    resolveFail++;
  }
}
console.log(`[解析] ${6 - resolveFail}/6 成功  耗时 ${resolveTimes.join(",")}ms`);

/* ---------- 第二项：模拟浏览器边播边下（连续 Range，看有没有断） ---------- */
const resolved = await getJson(`${BASE}/api/sources/resolve`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ musicInfo, sourceMode: "auto", quality: "320k", publicFallback: true }),
});
const audioUrl = resolved.data.url;
const total = Number((await fetch(`${BASE}/api/music/proxy?url=${encodeURIComponent(audioUrl)}`, {
  headers: { Range: "bytes=0-0" },
})).headers.get("content-range")?.split("/")?.[1] || 0);
console.log(`[取流] 音频总长 ${(total / 1024 / 1024).toFixed(2)} MB，开始连续分块拉取`);

// 播放器实际会按 64KB~256KB 一档次地取，这里模拟 12 次连续分块（约 3MB）
const CHUNK = 262144;
const chunkTimes = [];
const chunkFails = [];
for (let i = 0; i < 12; i++) {
  const start = i * CHUNK;
  const end = start + CHUNK - 1;
  const t0 = Date.now();
  try {
    const r = await fetch(`${BASE}/api/music/proxy?url=${encodeURIComponent(audioUrl)}`, {
      headers: { Range: `bytes=${start}-${end}` },
    });
    const buf = Buffer.from(await r.arrayBuffer());
    const dt = Date.now() - t0;
    if (!r.ok && r.status !== 206) throw new Error(`HTTP ${r.status}`);
    if (buf.length < CHUNK * 0.9) throw new Error(`短读 ${buf.length}/${CHUNK}`);
    chunkTimes.push(dt);
  } catch (e) {
    chunkFails.push(`#${i} ${e.message}`);
  }
}
const sorted = [...chunkTimes].sort((a, b) => a - b);
const avg = Math.round(chunkTimes.reduce((a, b) => a + b, 0) / (chunkTimes.length || 1));
const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
console.log(`[取流] ${chunkTimes.length}/12 块成功  平均 ${avg}ms  P95 ${p95}ms  最快 ${sorted[0]}ms  最慢 ${sorted[sorted.length - 1]}ms`);
if (chunkFails.length) console.log(`[取流] 失败: ${chunkFails.join(" | ")}`);

/* ---------- 第三项：逐块吞吐（判断够不够 320kbps 实时播放） ---------- */
const needKbps = 320;
const avgSecPerChunk = avg / 1000;
const bytesPerSec = CHUNK / (avgSecPerChunk || 1);
console.log(`[吞吐] 约 ${(bytesPerSec * 8 / 1000).toFixed(0)} kbps（320k 播放需要持续 ≥320kbps，且单块延迟要小于缓冲时间）`);

/* ---------- 结论 ---------- */
const ok = chunkFails.length === 0 && resolveFail === 0 && p95 < 1500;
console.log(ok ? "STABLE_OK" : "NOT_STABLE");
