/**
 * 临时诊断：取真机当前曲目的原始 LRC，确认是否含「曲：/词：」等制作信息行。
 */
const PORT = process.argv[2] || "9222";
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find((t) => t.type === "page");
const ws = new WebSocket(target.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(String(e.data));
  const slot = pending.get(msg.id);
  if (!slot) return;
  pending.delete(msg.id);
  msg.error ? slot.reject(new Error(JSON.stringify(msg.error))) : slot.resolve(msg.result);
});
await new Promise((res, rej) => {
  ws.addEventListener("open", res, { once: true });
  ws.addEventListener("error", rej, { once: true });
});
const send = (m, p = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method: m, params: p }));
  });
const evaluate = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};
await send("Runtime.enable");

const out = await evaluate(`
  (async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // 从页面上的播放条拿当前曲目 id：行内带 data-track-id 或 href
    let musicInfo = null;
    const raw = sessionStorage.getItem('music-holo-session') || localStorage.getItem('music-holo-session');
    // 直接调接口取当前播放歌曲的歌词：先从播放器 DOM 找曲名，再搜索
    const title = (document.querySelector('footer [title*="播放器"]')?.textContent || '').trim();
    const res = await fetch('/api/music/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyword: title, platform: 'netease' })
    });
    const sj = await res.json();
    const items = sj?.data?.items || sj?.data || [];
    const hit = (Array.isArray(items) ? items : []).find((t) => (t.name || '').includes('晴天')) || (Array.isArray(items) ? items[0] : null);
    if (!hit) return JSON.stringify({ err: 'no-hit', title, sj: JSON.stringify(sj).slice(0, 300) });
    const lr = await fetch('/api/music/lyric', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ musicInfo: { id: hit.id, platform: 'netease', name: hit.name, artist: hit.artist, album: hit.album, duration: hit.duration, picUrl: hit.picUrl, nativeParams: hit.nativeParams || {} } })
    });
    const lj = await lr.json();
    const lyric = lj?.data?.lyric || lj?.lyric || '';
    return JSON.stringify({
      title,
      hit: { id: hit.id, name: hit.name, artist: hit.artist },
      firstLines: String(lyric).split(/\\r?\\n/).slice(0, 14),
    });
  })()
`);
console.log(out);
try { ws.close(); } catch { /* ignore */ }
process.exit(0);
