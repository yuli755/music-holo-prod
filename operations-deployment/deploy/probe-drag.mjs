/**
 * 真机进度条拖拽探针（CDP）
 * ------------------------------------------------------------------
 * 为什么写成文件而不是内联：在 PowerShell -> node 的命令行里传中文字面量
 * 会被重编码成乱码，导致选择器匹配不到元素。这里把脚本落盘为 UTF-8 文件，
 * 用 aria-valuemax 这种纯 ASCII 特征识别进度条，彻底绕开编码问题。
 *
 * 用法：node probe-drag.mjs            # 播放首曲 + 拖拽进度条
 *       node probe-drag.mjs readhb     # 仅回读播放心跳
 */
const mode = process.argv[2] || "drag";

const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const target = list.find((t) => t.type === "page") || list[0];
if (!target) {
  console.log(JSON.stringify({ err: "no-page" }));
  process.exit(1);
}

const HB_KEY = "music-holo-playback-heartbeat-v1";

const SCRIPTS = {
  // 点击队列首曲开始播放，并回报心跳初值
  play: `(async()=>{
    const li=document.querySelector("li[role=button]");
    if(!li) return JSON.stringify({found:false});
    li.click();
    await new Promise(r=>setTimeout(r,14000));
    return JSON.stringify({
      track:li.innerText.slice(0,50).replace(/\\n/g," | "),
      hb:localStorage.getItem(${JSON.stringify(HB_KEY)})
    });
  })()`,

  // 模拟触屏拖拽：20% 按下 -> 45% -> 70% -> 释放
  drag: `(async()=>{
    const sliders=[...document.querySelectorAll("[role=slider]")]
      .filter(x=>Number(x.getAttribute("aria-valuemax"))>30 && x.getBoundingClientRect().width>50);
    if(!sliders.length) return JSON.stringify({err:"no-progress-slider"});
    const el=sliders[0], r=el.getBoundingClientRect();
    const read=()=>Number(el.getAttribute("aria-valuenow"));
    const y=r.top+r.height/2;
    const mk=(t,x)=>new PointerEvent(t,{bubbles:true,cancelable:true,pointerId:1,pointerType:"touch",clientX:x,clientY:y,isPrimary:true});
    if(typeof el.setPointerCapture!=="function") el.setPointerCapture=()=>{};
    const touchAction=getComputedStyle(el).touchAction;
    const max=Number(el.getAttribute("aria-valuemax"));
    const before=read();
    el.dispatchEvent(mk("pointerdown",r.left+r.width*0.20));
    await new Promise(s=>setTimeout(s,80));
    const atDown=read();
    el.dispatchEvent(mk("pointermove",r.left+r.width*0.45));
    await new Promise(s=>setTimeout(s,80));
    const atMid=read();
    el.dispatchEvent(mk("pointermove",r.left+r.width*0.70));
    await new Promise(s=>setTimeout(s,80));
    const atDrag=read();
    el.dispatchEvent(mk("pointerup",r.left+r.width*0.70));
    await new Promise(s=>setTimeout(s,3000));
    const after=read();
    return JSON.stringify({max,touchAction,before,atDown,atMid,atDrag,after,expected:Math.round(max*0.70)});
  })()`,

  // 回读心跳，用于锁屏/后台取证
  readhb: `JSON.stringify({
    hb:localStorage.getItem(${JSON.stringify(HB_KEY)}),
    visibility:document.visibilityState,
    now:Date.now()
  })`,
};

const expression = SCRIPTS[mode];
if (!expression) {
  console.log(JSON.stringify({ err: "unknown-mode", mode }));
  process.exit(1);
}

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
