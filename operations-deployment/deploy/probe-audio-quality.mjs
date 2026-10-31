/**
 * 音质链路取证探针（CDP）
 * ------------------------------------------------------------------
 * 用户反馈「音质很差」。音质由三段决定，必须分别取证才能定位：
 *   1. 请求端：设置里的目标音质，以及实际请求到的 br 参数；
 *   2. 传输端：音源直链返回的 Content-Type / Content-Length，
 *      据此反推实际码率（文件大小 ÷ 时长），这是最硬的证据；
 *   3. 播放端：是否被插入了额外的音频处理（均衡器、音效增益）。
 *
 * 只读取现场信息，不改动任何播放状态。
 */
const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const target = list.find((t) => t.type === "page") || list[0];
if (!target) {
  console.log(JSON.stringify({ err: "no-page" }));
  process.exit(1);
}

const expression = `(async()=>{
  const out={};

  // 1. 设置里的目标音质
  try{
    const raw=localStorage.getItem("music-holo-settings-v1")||localStorage.getItem("holo-settings");
    if(raw){const s=JSON.parse(raw);out.settingQuality=s.quality??null;out.settingKeys=Object.keys(s).slice(0,20);}
    else{
      // 兜底：扫描所有可能的设置键
      const keys=Object.keys(localStorage).filter(k=>/setting|quality|holo/i.test(k));
      out.settingCandidates=keys;
      for(const k of keys){
        try{const v=JSON.parse(localStorage.getItem(k));if(v&&v.quality){out.settingQuality=v.quality;out.settingFrom=k;break}}catch{}
      }
    }
  }catch(e){out.settingErr=String(e)}

  // 2. 当前播放音源：优先从播放缓存/最近播放记录里找真实直链
  try{
    const keys=Object.keys(localStorage);
    out.storageKeys=keys.slice(0,30);
    for(const k of keys){
      if(!/url|cache|play|track|current/i.test(k)) continue;
      const raw=localStorage.getItem(k);
      if(!raw||raw.length>200000) continue;
      const m=raw.match(/https?:\\/\\/[^"'\\s\\\\]{20,300}\\.(mp3|m4a|flac)[^"'\\s\\\\]{0,120}/i);
      if(m){out.audioUrl=m[0];out.audioUrlFrom=k;break}
      const m2=raw.match(/https?:\\/\\/[^"'\\s\\\\]*music\\.126\\.net[^"'\\s\\\\]{0,200}/i);
      if(m2){out.audioUrl=m2[0];out.audioUrlFrom=k;break}
    }
  }catch(e){out.urlErr=String(e)}

  // 3. 实测码率：HEAD 请求拿 Content-Length，结合时长反推
  if(out.audioUrl){
    try{
      const r=await fetch(out.audioUrl,{method:"HEAD"});
      out.httpStatus=r.status;
      out.contentType=r.headers.get("content-type");
      const len=r.headers.get("content-length");
      out.contentLength=len?Number(len):null;
    }catch(e){out.headErr=String(e)}
  }

  // 4. 播放端：原生播放时 WebView 没有 audio 元素，这里确认有无 WebAudio 处理链
  const audios=[...document.querySelectorAll("audio")];
  out.audioElements=audios.length;
  out.audioSrcs=audios.map(a=>({src:(a.src||"").slice(0,120),paused:a.paused,vol:a.volume,rate:a.playbackRate}));
  out.hasWebAudio=typeof AudioContext!=="undefined";

  // 5. 进度条读数，用于换算时长
  const sl=[...document.querySelectorAll("[role=slider]")]
    .filter(x=>Number(x.getAttribute("aria-valuemax"))>30 && x.getBoundingClientRect().width>50)[0];
  if(sl){out.durationSec=Number(sl.getAttribute("aria-valuemax"));out.positionSec=Number(sl.getAttribute("aria-valuenow"))}

  if(out.contentLength&&out.durationSec){
    out.measuredKbps=Math.round(out.contentLength*8/out.durationSec/1000);
  }
  return JSON.stringify(out);
})()`;

const ws = new WebSocket(target.webSocketDebuggerUrl);
const timer = setTimeout(() => {
  console.log(JSON.stringify({ err: "timeout" }));
  process.exit(1);
}, 60000);

ws.onopen = () =>
  ws.send(
    JSON.stringify({
      id: 1,
      method: "Runtime.evaluate",
      params: { expression, awaitPromise: true, returnByValue: true },
    })
  );
ws.onmessage = (e) => {
  clearTimeout(timer);
  const msg = JSON.parse(e.data);
  const value = msg?.result?.result?.value;
  console.log(typeof value === "string" ? value : JSON.stringify(msg?.result ?? msg));
  process.exit(0);
};
ws.onerror = () => {
  clearTimeout(timer);
  console.log(JSON.stringify({ err: "ws-error" }));
  process.exit(1);
};
