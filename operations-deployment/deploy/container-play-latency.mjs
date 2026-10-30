// 测量「点播放 → 拿到可播直链」的真实耗时，定位卡顿/延迟在哪个环节
// 用法：docker exec music-aggregator-app node /tmp/container-play-latency.mjs
const BASE = "http://127.0.0.1:3000";

async function j(url, init) {
  const r = await fetch(url, init);
  const t = await r.text();
  return { status: r.status, body: t, json: (() => { try { return JSON.parse(t); } catch { return null; } })() };
}

const s = await j(`${BASE}/api/music/search?platform=netease&keyword=${encodeURIComponent("晴天")}&limit=3`);
const t = s.json.data[0];
const musicInfo = {
  platform: "netease", id: t.id, name: t.name,
  artist: (t.artists || []).map((a) => a.name).join(" / "),
  artists: t.artists,
  album: typeof t.album === "string" ? t.album : t.album?.name || "",
  duration: t.duration, picUrl: t.picUrl, nativeParams: t.nativeParams,
};

console.log("=== 连续 6 次「解析」耗时（这就是点播放后要等的）===");
const times = [];
for (let i = 0; i < 6; i++) {
  const t0 = Date.now();
  try {
    const r = await j(`${BASE}/api/sources/resolve`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ musicInfo, sourceMode: "auto", quality: "320k", publicFallback: true }),
    });
    const ms = Date.now() - t0;
    times.push(ms);
    const src = r.json?.data?.source || r.json?.data?.sourceId || "?";
    console.log(`  #${i} ${r.status} ${ms}ms  success=${r.json?.success}  source=${src}`);
  } catch (e) {
    const ms = Date.now() - t0;
    times.push(ms);
    console.log(`  #${i} FAIL ${ms}ms ${e.message}`);
  }
}
const sorted = [...times].sort((a, b) => a - b);
console.log(`  中位 ${sorted[Math.floor(sorted.length / 2)]}ms  最慢 ${sorted[sorted.length - 1]}ms`);

console.log("\n=== 首字节延迟（真实播放感受）===");
const r0 = await j(`${BASE}/api/sources/resolve`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ musicInfo, sourceMode: "auto", quality: "320k", publicFallback: true }),
});
const audioUrl = r0.json.data.url;
for (let i = 0; i < 3; i++) {
  const t0 = Date.now();
  const resp = await fetch(`${BASE}/api/music/proxy?url=${encodeURIComponent(audioUrl)}`, { headers: { Range: "bytes=0-65535" } });
  const reader = resp.body.getReader();
  const { value } = await reader.read();
  const ttfb = Date.now() - t0;
  await reader.cancel().catch(() => {});
  console.log(`  #${i} 首字节 ${ttfb}ms（${value?.length ?? 0}B）`);
}
