/**
 * 播放期重渲染频率探针（CDP）
 * ------------------------------------------------------------------
 * 卡顿修复的量化证据：播放时界面只显示到秒，所以进度 state 跨整秒才更新。
 * 这里不插桩 React，而是直接观测两个可外部测量的指标：
 *   1. 进度条 aria-valuenow 在采样窗口内的变化次数 —— 应约等于经过的秒数，
 *      修复前每 500ms（原生）或 250ms（Web）一次，会明显高于秒数；
 *   2. requestAnimationFrame 的实际帧间隔 —— 反映主线程是否被重渲染拖住。
 */
const WINDOW_MS = Number(process.argv[2] || 10000);

const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const target = list.find((t) => t.type === "page") || list[0];
if (!target) {
  console.log(JSON.stringify({ err: "no-page" }));
  process.exit(1);
}

const expression = `(async()=>{
  const el=[...document.querySelectorAll("[role=slider]")]
    .filter(x=>Number(x.getAttribute("aria-valuemax"))>30 && x.getBoundingClientRect().width>50)[0];
  if(!el) return JSON.stringify({err:"no-slider"});

  // 观测 aria-valuenow 的写入次数（MutationObserver 只在属性真的变化时触发）
  let attrWrites=0;
  const mo=new MutationObserver(muts=>{attrWrites+=muts.length});
  mo.observe(el,{attributes:true,attributeFilter:["aria-valuenow"]});

  // 观测帧间隔，评估主线程是否被长任务阻塞
  const frames=[];
  let last=performance.now();
  let raf=0;
  const tick=(now)=>{frames.push(now-last);last=now;raf=requestAnimationFrame(tick)};
  raf=requestAnimationFrame(tick);

  const t0=performance.now();
  await new Promise(r=>setTimeout(r,${WINDOW_MS}));
  const elapsedMs=performance.now()-t0;
  mo.disconnect();
  cancelAnimationFrame(raf);

  frames.sort((a,b)=>a-b);
  const pick=(p)=>frames.length?Math.round(frames[Math.min(frames.length-1,Math.floor(frames.length*p))]*10)/10:null;
  const longFrames=frames.filter(d=>d>50).length;

  return JSON.stringify({
    elapsedSec:Math.round(elapsedMs/1000*10)/10,
    progressWrites:attrWrites,
    writesPerSec:Math.round(attrWrites/(elapsedMs/1000)*100)/100,
    frameCount:frames.length,
    fps:Math.round(frames.length/(elapsedMs/1000)*10)/10,
    frameMs:{p50:pick(0.5),p95:pick(0.95),max:frames.length?Math.round(frames[frames.length-1]*10)/10:null},
    framesOver50ms:longFrames
  });
})()`;

const ws = new WebSocket(target.webSocketDebuggerUrl);
const timer = setTimeout(() => {
  console.log(JSON.stringify({ err: "timeout" }));
  process.exit(1);
}, WINDOW_MS + 30000);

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
