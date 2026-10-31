/**
 * 歌词全屏页进度条拖拽探针（CDP）
 * ------------------------------------------------------------------
 * 歌词页进度条此前只有 onClick，本轮改为共用 useDragSeek。
 * 这个探针负责打开歌词页，定位页内进度条，模拟触屏拖拽并回报各阶段读数。
 *
 * 判据：touchAction 必须是 none；atDrag 应接近 expected；
 *       松手后 after 不应回落到 0 附近。
 */
const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const target = list.find((t) => t.type === "page") || list[0];
if (!target) {
  console.log(JSON.stringify({ err: "no-page" }));
  process.exit(1);
}

const expression = `(async()=>{
  const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));

  // 展开全屏歌词：按 aria-label 找，避免依赖中文字面量匹配正文
  const opener=[...document.querySelectorAll("button")]
    .find(b=>(b.getAttribute("aria-label")||"").indexOf("\\u6b4c\\u8bcd")>=0);
  if(!opener) return JSON.stringify({err:"no-lyric-button"});
  opener.click();
  await sleep(2500);

  // 歌词页进度条：可见、宽度够、valuemax 是秒数量级，且位于页面下半部
  const bars=[...document.querySelectorAll("[role=slider]")].filter(x=>{
    const r=x.getBoundingClientRect();
    return Number(x.getAttribute("aria-valuemax"))>30 && r.width>50 && r.height>0;
  });
  if(!bars.length) return JSON.stringify({err:"no-slider-in-lyric",sliderTotal:document.querySelectorAll("[role=slider]").length});

  // 取最靠下那条（歌词页底部控制区）
  bars.sort((a,b)=>b.getBoundingClientRect().top-a.getBoundingClientRect().top);
  const el=bars[0];
  const r=el.getBoundingClientRect();
  const y=r.top+r.height/2;
  const max=Number(el.getAttribute("aria-valuemax"));
  const read=()=>Number(el.getAttribute("aria-valuenow"));
  const mk=(t,x)=>new PointerEvent(t,{bubbles:true,cancelable:true,pointerId:1,pointerType:"touch",clientX:x,clientY:y,isPrimary:true,buttons:1});
  if(typeof el.setPointerCapture!=="function") el.setPointerCapture=()=>{};

  const touchAction=getComputedStyle(el).touchAction;
  const before=read();
  el.dispatchEvent(mk("pointerdown",r.left+r.width*0.20));
  await sleep(100);
  const atDown=read();
  el.dispatchEvent(mk("pointermove",r.left+r.width*0.45));
  await sleep(100);
  const atMid=read();
  el.dispatchEvent(mk("pointermove",r.left+r.width*0.70));
  await sleep(100);
  const atDrag=read();
  el.dispatchEvent(mk("pointerup",r.left+r.width*0.70));
  await sleep(3000);
  const after=read();
  return JSON.stringify({max,touchAction,before,atDown,atMid,atDrag,after,expected:Math.round(max*0.70),barTop:Math.round(r.top)});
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
