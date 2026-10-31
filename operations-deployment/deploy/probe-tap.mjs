/**
 * 歌词页点击语义验证探针（CDP）
 * ------------------------------------------------------------------
 * 验证三件事：
 *   1. 进入歌词页先看到播放形态（左视觉可见，不是满屏歌词）；
 *   2. 单击舞台 → 进入歌词层，播放状态不变；
 *   3. 双击舞台 → 播放/暂停翻转，视图不跳层。
 *
 * 播放状态从心跳的 positionSec 是否推进来判断，比读 DOM 可靠。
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
  const vh=innerHeight;

  // 开播并进入歌词页
  const cov=[...document.querySelectorAll("button")].find(b=>(b.getAttribute("aria-label")||"").indexOf("\\u5c55\\u5f00")>=0);
  if(cov) cov.click();
  await sleep(3800);

  const root=document.querySelector('[class*="z-[60]"]');
  if(!root) return JSON.stringify({err:"stage-not-open"});

  const stageOf=()=>{
    const el=root.querySelector(".stage-prop-root");
    if(!el) return {present:false,h:0};
    const r=el.getBoundingClientRect();
    return {present:true,h:Math.round(r.height)};
  };

  // 第一层：必须先看到播放形态
  const layer1={stage:stageOf(),headerBtns:root.querySelector("header")?[...root.querySelector("header").querySelectorAll("button")].filter(b=>b.getBoundingClientRect().width>0).length:null};

  const stage=root.querySelector(".stage-prop-root");
  if(!stage) return JSON.stringify({err:"no-stage-root",layer1});
  const r=stage.getBoundingClientRect();
  // 点在舞台角落的空白处，避开中间的唱片/封面主体
  const px=Math.round(r.left+r.width*0.12);
  const py=Math.round(r.top+r.height*0.15);
  const tap=()=>{
    const o={bubbles:true,cancelable:true,clientX:px,clientY:py,view:window};
    stage.dispatchEvent(new MouseEvent("click",o));
  };

  // 单击 → 看词。等待超过双击窗口，让延迟的单击真正执行
  const posA=hb().positionSec;
  tap();
  await sleep(700);
  const afterSingle={stage:stageOf(),posChanged:hb().positionSec!==posA};

  // 回到第一层准备测双击
  const back=[...root.querySelectorAll("button")].find(b=>{
    const a=(b.getAttribute("aria-label")||"");
    return a.indexOf("\\u9ed1\\u80f6")>=0||a.indexOf("\\u5de8\\u5e45")>=0;
  });
  if(back) back.click();
  await sleep(1500);
  const stage2=root.querySelector(".stage-prop-root");
  if(!stage2) return JSON.stringify({err:"cannot-return",layer1,afterSingle});

  // 双击 → 播放/暂停。先记录位置，双击后等 2.5s 看是否停止推进
  const r2=stage2.getBoundingClientRect();
  const qx=Math.round(r2.left+r2.width*0.12);
  const qy=Math.round(r2.top+r2.height*0.15);
  const dtap=()=>{
    const o={bubbles:true,cancelable:true,clientX:qx,clientY:qy,view:window};
    stage2.dispatchEvent(new MouseEvent("click",o));
  };
  const viewBefore=stageOf();
  const posB=hb().positionSec;
  dtap(); await sleep(80); dtap();
  await sleep(2600);
  const posC=hb().positionSec;
  const afterDouble={
    stage:stageOf(),
    stayedOnSameLayer:stageOf().present===viewBefore.present,
    posBefore:posB,
    posAfter:posC,
    playbackToggled:posB===posC
  };

  return JSON.stringify({layer1,afterSingle,afterDouble});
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
