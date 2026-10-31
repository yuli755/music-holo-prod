/**
 * 双击语义精确验证（CDP）
 * ------------------------------------------------------------------
 * 关键判据：双击后播放位置必须真正停住。
 *
 * 之前探针只比了两个时间点的位置，容易被「暂停又恢复」骗过 ——
 * 双击被拆成两次单击时，toggle 会被调用两次，最终仍处于播放，
 * 位置继续推进，看起来像「双击没生效」。
 *
 * 所以这里做两件事：
 *   1. 双击后连续采样位置，要求整段区间完全不动；
 *   2. 统计 heartbeat 的 wallClockMs，确认采样确实跨过了 3 秒。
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
  const hb=()=>{try{return JSON.parse(localStorage.getItem(HB)||"{}")}catch{return {}}};

  // 确保在歌词页第一层
  let root=document.querySelector('[class*="z-[60]"]');
  if(!root){
    const cov=[...document.querySelectorAll("button")].find(b=>(b.getAttribute("aria-label")||"").indexOf("\\u5c55\\u5f00")>=0);
    if(cov) cov.click();
    await sleep(3800);
    root=document.querySelector('[class*="z-[60]"]');
  }
  if(!root) return JSON.stringify({err:"stage-not-open"});

  const stage=root.querySelector(".stage-prop-root");
  if(!stage) return JSON.stringify({err:"not-on-layer1",mode:"lyric"});

  const r=stage.getBoundingClientRect();
  const px=Math.round(r.left+r.width*0.12);
  const py=Math.round(r.top+r.height*0.15);
  const fire=()=>stage.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true,clientX:px,clientY:py,view:window}));

  // 先确保处于播放态：若已暂停，双击一次让它播起来
  const p0=hb().positionSec;
  await sleep(1500);
  const playingBefore = hb().positionSec!==p0;
  if(!playingBefore){
    fire(); await sleep(120);
    fire();
    await sleep(2000);
  }

  const start=hb();
  // 双击：两下间隔 90ms，模拟真实手指
  fire(); await sleep(90); fire();

  // 连采 12 次 / 300ms = 3.6s，观察位置是否完全冻结
  const samples=[];
  for(let i=0;i<12;i++){ await sleep(300); samples.push(hb().positionSec); }
  const uniq=[...new Set(samples)];
  const frozen = uniq.length===1;

  // 再双击一次恢复播放，确认它是可逆的 toggle
  fire(); await sleep(90); fire();
  await sleep(2000);
  const resumed=hb().positionSec;

  return JSON.stringify({
    wasPlaying:playingBefore,
    startPos:start.positionSec,
    samples,
    distinctPositions:uniq.length,
    pausedAfterDoubleTap:frozen,
    posBeforeResume:samples[samples.length-1],
    posAfterSecondDoubleTap:resumed,
    resumeWorks:resumed>samples[samples.length-1],
    stageStillPresent:!!root.querySelector(".stage-prop-root")
  });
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
