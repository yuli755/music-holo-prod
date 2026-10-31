/**
 * 歌名被遮挡定位探针（CDP）
 * ------------------------------------------------------------------
 * 不猜，直接用 elementFromPoint 问浏览器：歌名所在位置最上层是谁。
 *
 * 做法：
 *   1. 找出页面里所有显示曲名的候选元素（播放器栏 + 歌词页头部）；
 *   2. 对每个元素取中心点，调 elementFromPoint；
 *   3. 若命中的不是它自己或它的子孙，就说明被别的元素盖住了，
 *      把那个元素的类名、z-index、尺寸全部打印出来。
 */
const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const target = list.find((t) => t.type === "page") || list[0];
if (!target) {
  console.log(JSON.stringify({ err: "no-page" }));
  process.exit(1);
}

const expression = `(()=>{
  const desc=(el)=>{
    if(!el) return null;
    const cs=getComputedStyle(el);
    const r=el.getBoundingClientRect();
    return {
      tag:el.tagName.toLowerCase(),
      cls:(el.className||"").toString().slice(0,110),
      z:cs.zIndex,
      pos:cs.position,
      opacity:cs.opacity,
      pe:cs.pointerEvents,
      bg:cs.backgroundColor,
      rect:{x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}
    };
  };

  // 候选：带 title 属性或文本较短且像曲名的元素，优先找播放器栏区域
  const all=[...document.querySelectorAll("div,span,p,h1,h2,h3,a")];
  const vh=innerHeight, vw=innerWidth;

  // 播放器栏：视口底部 140px 内
  const barTexts=all.filter(el=>{
    const r=el.getBoundingClientRect();
    if(r.width<40||r.height<8) return false;
    if(r.top < vh-150) return false;
    const t=(el.textContent||"").trim();
    return t.length>0 && t.length<60 && el.children.length===0;
  });

  const findings=[];
  for(const el of barTexts.slice(0,10)){
    const r=el.getBoundingClientRect();
    const cx=Math.min(vw-2,Math.max(2,r.left+r.width/2));
    const cy=Math.min(vh-2,Math.max(2,r.top+r.height/2));
    const hit=document.elementFromPoint(cx,cy);
    const covered = hit && hit!==el && !el.contains(hit) && !hit.contains(el);
    findings.push({
      text:(el.textContent||"").trim().slice(0,40),
      self:desc(el),
      point:{x:Math.round(cx),y:Math.round(cy)},
      hit:desc(hit),
      covered:!!covered
    });
  }

  // 全屏覆盖物盘查：面积接近视口且不透明的元素最可疑
  const bigOverlays=all.filter(el=>{
    const r=el.getBoundingClientRect();
    const cs=getComputedStyle(el);
    if(cs.position!=="fixed"&&cs.position!=="absolute") return false;
    if(r.width < vw*0.8 || r.height < vh*0.5) return false;
    if(cs.visibility==="hidden"||cs.display==="none") return false;
    if(parseFloat(cs.opacity)<0.05) return false;
    return true;
  }).slice(0,8).map(desc);

  return JSON.stringify({
    viewport:{w:vw,h:vh},
    lyricStageOpen: !!document.querySelector(".stage-prop-root"),
    coveredCount: findings.filter(f=>f.covered).length,
    findings,
    bigOverlays
  });
})()`;

const ws = new WebSocket(target.webSocketDebuggerUrl);
const timer = setTimeout(() => {
  console.log(JSON.stringify({ err: "timeout" }));
  process.exit(1);
}, 30000);

ws.onopen = () =>
  ws.send(
    JSON.stringify({
      id: 1,
      method: "Runtime.evaluate",
      params: { expression, returnByValue: true },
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
