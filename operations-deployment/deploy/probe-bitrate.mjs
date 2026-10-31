/**
 * 实际码率取证（宿主机直连验证）
 * ------------------------------------------------------------------
 * 「音质差」必须用实测码率回答，不能靠设置项里写的目标音质。
 * 做法：用应用同一套解析逻辑拿到直链，HEAD 读 Content-Length，
 * 结合时长反推实际码率，并和用户设置的目标音质对比。
 *
 * 用法：node probe-bitrate.mjs <歌曲名关键词>
 */
const keyword = process.argv[2] || "谁的错";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

async function jget(url, init) {
  const r = await fetch(url, { headers: { "User-Agent": UA }, ...init });
  const text = await r.text();
  try {
    return { status: r.status, json: JSON.parse(text) };
  } catch {
    return { status: r.status, text: text.slice(0, 200) };
  }
}

const report = { keyword, steps: [] };

// 1. 搜索歌曲拿 id
const search = await jget(
  `https://music-api.gdstudio.xyz/api.php?types=search&source=netease&name=${encodeURIComponent(keyword)}&count=3&pages=1`
);
report.steps.push({ step: "search", status: search.status, hit: Array.isArray(search.json) ? search.json.length : 0 });
const song = Array.isArray(search.json) ? search.json[0] : null;
if (!song) {
  report.error = "search-failed";
  console.log(JSON.stringify(report, null, 1));
  process.exit(1);
}
report.song = { id: song.id, name: song.name, artist: song.artist };

// 2. 逐个码率档位取直链并实测
//    GD 的 br 档位：128 / 320 / 740(flac) / 999(hires)
for (const br of [128, 320, 740, 999]) {
  const entry = { br };
  try {
    const u = await jget(
      `https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=${encodeURIComponent(song.id)}&br=${br}`
    );
    entry.resolveStatus = u.status;
    const url = u.json?.url;
    entry.reportedBr = u.json?.br ?? null;
    if (!url) {
      entry.result = "no-url";
      report.steps.push(entry);
      continue;
    }
    entry.urlHost = new URL(url.startsWith("//") ? `https:${url}` : url).host;

    const head = await fetch(url.startsWith("//") ? `https:${url}` : url, {
      method: "HEAD",
      headers: { "User-Agent": UA },
    });
    entry.httpStatus = head.status;
    entry.contentType = head.headers.get("content-type");
    const len = head.headers.get("content-length");
    entry.bytes = len ? Number(len) : null;
    entry.ext = (url.match(/\.(mp3|m4a|flac)(\?|$)/i) || [])[1] || null;
  } catch (e) {
    entry.error = String(e).slice(0, 120);
  }
  report.steps.push(entry);
}

// 3. 用 320k 档的时长基准反推各档实际码率
const withBytes = report.steps.filter((s) => s.bytes);
if (withBytes.length) {
  // 以文件最大的那档作为完整曲目，估算时长后统一换算
  const ref = withBytes.reduce((a, b) => (b.bytes > a.bytes ? b : a));
  report.note =
    "measuredKbps = bytes*8/durationSec/1000；durationSec 取自真机进度条读数，需与被测曲目一致";
  report.referenceLargest = { br: ref.br, bytes: ref.bytes, ext: ref.ext };
  const DURATION_SEC = Number(process.argv[3] || 0);
  if (DURATION_SEC > 0) {
    report.durationSec = DURATION_SEC;
    for (const s of withBytes) s.measuredKbps = Math.round((s.bytes * 8) / DURATION_SEC / 1000);
  }
}

console.log(JSON.stringify(report, null, 1));
