/**
 * 自动续播验证探针（CDP）
 * ------------------------------------------------------------------
 * 验证「一曲放完自动放下一首」。
 *
 * 做法：读出当前曲目名，把进度拖到接近结尾，等待原生推送 ended，
 * 再读曲目名，确认它变成了另一首。
 *
 * 为什么不等整首放完：一首歌 3 分钟，真机验证不能等那么久。
 * 直接 seek 到末尾前几秒，走的是完全相同的 STATE_ENDED 代码路径。
 */
const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const target = list.find((t) => t.type === "page") || list[0];
if (!target) {
  console.log(JSON.stringify({ err: "no-page" }));
  process.exit(1);
}

const expression = `(async()=>{
  const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
  const HB="music-holo-playback-heartbeat-v1";
  const readTitle=()=>{try{return JSON.parse(localStorage.getItem(HB)||"{}").title||null}catch{return null}};
  const readPos=()=>{try{return JSON.parse(localStorage.getItem(HB)||"{}").positionSec??null}catch{return null}};

  const before=readTitle();

  // 找到可拖拽的进度条（宽度足够且 aria-valuemax 是秒数）
  const bars=[...document.querySelectorAll('[role="slider"]')].filter(el=>{
    const r=el.getBoundingClientRect();
    return r.width>50 && Number(el.getAttribute("aria-valuemax"))>30;
  });
  if(!bars.length) return JSON.stringify({err:"no-slider",before});
  const bar=bars[bars.length-1];
  const dur=Number(bar.getAttribute("aria-valuemax"))||0;
  const rect=bar.getBoundingClientRect();

  // 拖到 97% 处：剩几秒即到结尾，走真实的 STATE_ENDED 路径
  const ratio=0.97;
  const x=rect.left+rect.width*ratio;
  const y=rect.top+rect.height/2;
  const opts={bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:1,pointerType:"touch",isPrimary:true,button:0,buttons:1};
  bar.dispatchEvent(new PointerEvent("pointerdown",opts));
  bar.dispatchEvent(new PointerEvent("pointermove",opts));
  bar.dispatchEvent(new PointerEvent("pointerup",{...opts,buttons:0}));

  const seekedTo=Math.round(dur*ratio);

  // 等待播放越过结尾并触发续播（结尾剩余 + 解析下一首的时间）
  let changedAt=null;
  let lastPos=null;
  for(let i=0;i<40;i++){
    await sleep(1000);
    const t=readTitle();
    lastPos=readPos();
    if(t && before && t!==before){changedAt=i+1;break}
  }

  return JSON.stringify({
    before,
    after:readTitle(),
    durationSec:dur,
    seekedTo,
    advanced:changedAt!==null,
    secondsUntilAdvance:changedAt,
    lastPositionSec:lastPos
  });
})()`;

const ws = new WebSocket(target.webSocketDebuggerUrl);
const timer = setTimeout(() => {
  console.log(JSON.stringify({ err: "timeout" }));
  process.exit(1);
}, 90000);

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
