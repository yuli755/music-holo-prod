/**
 * 真机搜索并起播探针（CDP）
 * ------------------------------------------------------------------
 * 全新安装后本地没有任何歌曲，首页无可点条目，必须先搜索。
 * React 受控输入框不能直接赋值 `el.value`，否则 React 状态不更新；
 * 必须走原生 value setter 再派发 input 事件。
 *
 * 用法：node probe-search.mjs <关键词>
 */
const keyword = process.argv[2] || "周杰伦";

const list = await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json());
const target = list.find((t) => t.type === "page") || list[0];
if (!target) {
  console.log(JSON.stringify({ err: "no-page" }));
  process.exit(1);
}

const expression = `(async()=>{
  const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
  const inputs=[...document.querySelectorAll("input")];
  const box=inputs.find(x=>x.type==="search")||inputs.find(x=>x.type==="text")||inputs[0];
  if(!box) return JSON.stringify({err:"no-input",inputCount:inputs.length});

  // React 受控输入：必须用原生 setter + input 事件，直接赋 value 不会更新状态
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
  box.focus();
  setter.call(box, ${JSON.stringify(keyword)});
  box.dispatchEvent(new Event("input",{bubbles:true}));
  await sleep(300);
  box.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",bubbles:true}));
  const form=box.closest("form");
  if(form) form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));
  await sleep(9000);

  const rows=[...document.querySelectorAll("li[role=button]")];
  if(!rows.length) return JSON.stringify({err:"no-results",body:document.body.innerText.slice(0,200)});

  rows[0].click();
  await sleep(15000);
  const sliders=[...document.querySelectorAll("[role=slider]")]
    .filter(x=>Number(x.getAttribute("aria-valuemax"))>30 && x.getBoundingClientRect().width>50);
  return JSON.stringify({
    results:rows.length,
    picked:rows[0].innerText.slice(0,60).replace(/\\n/g," | "),
    progressSliders:sliders.length,
    touchAction:sliders[0]?getComputedStyle(sliders[0]).touchAction:null,
    valueMax:sliders[0]?sliders[0].getAttribute("aria-valuemax"):null,
    heartbeat:localStorage.getItem("music-holo-playback-heartbeat-v1")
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
