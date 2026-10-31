/**
 * 沉浸式可视化频谱验证探针（CDP）
 * ------------------------------------------------------------------
 * 验证原生 FFT → 前端共享能量 → 3D 可视化这条链路真的通了。
 *
 * 判据（全部必须成立才算沉浸式生效）：
 *   1. 歌词舞台存在 WebGL canvas（3D 真的挂载了，不是 CSS 兜底）；
 *   2. --wave-* CSS 变量在采样窗口内持续变化（频谱确实在驱动视觉）；
 *   3. 变量取值有足够动态范围（不是恒定值，说明跟着音乐起伏）。
 */
const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const target = list.find((t) => t.type === "page") || list[0];
if (!target) {
  console.log(JSON.stringify({ err: "no-page" }));
  process.exit(1);
}

const expression = `(async()=>{
  const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));

  // 打开全屏歌词舞台
  const op=[...document.querySelectorAll("button")]
    .find(b=>(b.getAttribute("aria-label")||"").indexOf("\\u6b4c\\u8bcd")>=0);
  if(op) op.click();
  await sleep(4000);

  // 统计画布类型：WebGL 说明 3D 真的在渲染
  const canvases=[...document.querySelectorAll("canvas")];
  const gl=canvases.filter(c=>{try{return !!(c.getContext("webgl2")||c.getContext("webgl"))}catch{return false}});

  // 采样 --wave-* 变量，确认频谱在驱动视觉
  const findWaveHost=()=>{
    const all=document.querySelectorAll("*");
    for(const el of all){
      const v=el.style.getPropertyValue("--wave-power");
      if(v!=="") return el;
    }
    return null;
  };
  const host=findWaveHost();

  const samples=[];
  const frames=[];
  let last=performance.now();
  let raf=requestAnimationFrame(function tick(now){frames.push(now-last);last=now;raf=requestAnimationFrame(tick)});
  for(let i=0;i<24;i++){
    await sleep(250);
    if(host){
      samples.push({
        bass:Number(host.style.getPropertyValue("--wave-bass"))||0,
        mid:Number(host.style.getPropertyValue("--wave-mid"))||0,
        treble:Number(host.style.getPropertyValue("--wave-treble"))||0,
        power:Number(host.style.getPropertyValue("--wave-power"))||0
      });
    }
  }
  cancelAnimationFrame(raf);

  const powers=samples.map(s=>s.power);
  const nonZero=powers.filter(p=>p>0.001).length;
  const uniq=new Set(powers.map(p=>p.toFixed(3))).size;
  frames.sort((a,b)=>a-b);
  const pk=(p)=>frames.length?Math.round(frames[Math.min(frames.length-1,Math.floor(frames.length*p))]*10)/10:null;

  return JSON.stringify({
    canvasTotal:canvases.length,
    webglCanvas:gl.length,
    waveHostFound:!!host,
    sampleCount:samples.length,
    nonZeroPower:nonZero,
    distinctPowerValues:uniq,
    powerRange:powers.length?{min:Math.min(...powers).toFixed(3),max:Math.max(...powers).toFixed(3)}:null,
    lastSample:samples[samples.length-1]||null,
    fps:frames.length?Math.round(frames.length/(frames.reduce((a,b)=>a+b,0)/1000)*10)/10:null,
    frameMs:{p50:pk(0.5),p95:pk(0.95)},
    framesOver100ms:frames.filter(d=>d>100).length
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
