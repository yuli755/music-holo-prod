/**
 * 音源请求抓包探针（CDP Network 域）
 * ------------------------------------------------------------------
 * 音质诊断必须看真实请求：解析接口带的 br 参数，以及最终音频直链的
 * Content-Type / Content-Length。localStorage 里不一定留痕，所以直接
 * 开 Network 域监听，在窗口期内切一首歌，把全过程请求录下来。
 *
 * 用法：node probe-netcapture.mjs [窗口毫秒，默认 25000]
 */
const WINDOW_MS = Number(process.argv[2] || 25000);

const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const target = list.find((t) => t.type === "page") || list[0];
if (!target) {
  console.log(JSON.stringify({ err: "no-page" }));
  process.exit(1);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
let nextId = 1;
const send = (method, params) => ws.send(JSON.stringify({ id: nextId++, method, params }));

/** requestId -> 请求信息 */
const reqs = new Map();
const interesting = (url) =>
  /br=|\/song\/url|music\.126\.net|gdstudio|\.mp3|\.m4a|\.flac|types=url/i.test(url);

ws.onopen = () => {
  send("Network.enable", {});
  // 窗口期内切歌，确保能抓到完整的解析 + 取流过程
  setTimeout(() => {
    send("Runtime.evaluate", {
      expression: `(()=>{const rows=[...document.querySelectorAll("li[role=button]")];if(rows[1]){rows[1].click();return "clicked-2nd"}if(rows[0]){rows[0].click();return "clicked-1st"}return "no-row"})()`,
      returnByValue: true,
    });
  }, 1200);
};

ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  const m = msg.method;
  const p = msg.params;
  if (m === "Network.requestWillBeSent" && p?.request?.url && interesting(p.request.url)) {
    reqs.set(p.requestId, { url: p.request.url, method: p.request.method, postData: p.request.postData?.slice(0, 200) });
  } else if (m === "Network.responseReceived" && reqs.has(p.requestId)) {
    const r = reqs.get(p.requestId);
    r.status = p.response.status;
    r.mimeType = p.response.mimeType;
    const h = p.response.headers || {};
    r.contentType = h["content-type"] || h["Content-Type"];
    const len = h["content-length"] || h["Content-Length"];
    r.contentLength = len ? Number(len) : null;
  } else if (m === "Network.loadingFinished" && reqs.has(p.requestId)) {
    const r = reqs.get(p.requestId);
    if (p.encodedDataLength) r.transferred = p.encodedDataLength;
  }
};

await new Promise((r) => setTimeout(r, WINDOW_MS));

const rows = [...reqs.values()];
// 解析接口：带 br 参数或 types=url 的请求
const resolveCalls = rows
  .filter((r) => /br=|types=url|\/song\/url/i.test(r.url))
  .map((r) => ({
    url: r.url.length > 180 ? r.url.slice(0, 180) + "…" : r.url,
    method: r.method,
    postData: r.postData,
    status: r.status,
    brParam: (r.url.match(/[?&]br=(\d+)/) || r.postData?.match(/br=(\d+)/) || [])[1] || null,
  }));
// 音频流：MIME 是 audio，或后缀是音频格式
const mediaStreams = rows
  .filter((r) => /^audio\//i.test(r.contentType || r.mimeType || "") || /\.(mp3|m4a|flac)(\?|$)/i.test(r.url))
  .map((r) => ({
    url: r.url.slice(0, 150) + (r.url.length > 150 ? "…" : ""),
    status: r.status,
    contentType: r.contentType || r.mimeType,
    contentLength: r.contentLength,
    transferred: r.transferred ?? null,
  }));

console.log(
  JSON.stringify(
    {
      windowSec: WINDOW_MS / 1000,
      totalCaptured: rows.length,
      resolveCalls,
      mediaStreams,
    },
    null,
    1
  )
);
process.exit(0);
