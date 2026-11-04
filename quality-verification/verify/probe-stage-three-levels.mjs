/**
 * 三层递进验收（CDP，驱动 Music Holo 应用内 WebView）
 * 首页 → 播放器层 → 歌词层 → 返回。每层截图 + 状态断言。
 * 用法：node qa-verify-stage.mjs
 */
const CDP = "http://127.0.0.1:9241";

const list = await fetch(`${CDP}/json/list`).then((r) => r.json());
const target = list.find((t) => t.type === "page") || list[0];
if (!target) { console.log(JSON.stringify({ err: "no-page" })); process.exit(1); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg.result);
    pending.delete(msg.id);
  }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const evalJs = (expression) =>
  send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
    .then((r) => r?.result?.value);

ws.onopen = async () => {
  const out = { steps: [] };
  try {
    // 1) 就绪：验收当前已加载的 APK 内置页面（不导航）
    await send("Page.enable");
    await send("Runtime.enable");
    await wait(8000);

    const snap = () =>
      evalJs(`(async()=>{
        const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
        await sleep(600);
        const hb=()=>{try{return JSON.parse(localStorage.getItem("music-holo-playback-heartbeat-v1")||"{}")}catch{return {}}};
        const bars=[...document.querySelectorAll('[class*="z-[60]"]')];
        const stage=bars[0];
        const stageOf=()=>{
          if(!stage) return {present:false};
          const el=stage.querySelector(".stage-prop-root");
          return {present:!!el,h:el?Math.round(el.getBoundingClientRect().height):0};
        };
        const bodyText=document.body.innerText.slice(0,600);
        return {
          url:location.href,
          title:document.title,
          playback: hb(),
          stage: stageOf(),
          hasLyricFull: !!stage && !!stage.querySelector(".holo-stage-lyric"),
          previewEntry: bodyText.indexOf("\\u6b63\\u5728\\u64ad\\u653e")>=0,
          hasList: bodyText.indexOf("\\u6392\\u884c\\u699c")>=0,
          hasSearch: !!document.querySelector("input[type=search]"),
          body: bodyText.slice(0,120),
        };
      })()`);

    // 2) 首页 + 底部播放条
    const home = await snap();
    out.steps.push({ step: "home", ...home });

    // 3) 若首页是搜索框就点播一条：搜索一个词
    const searchExpr = `(async()=>{
      const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
      const box=document.querySelector("input[type=search]");
      if(!box) return JSON.stringify({err:"no-search"});
      const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
      box.focus(); setter.call(box,"\\u5468\\u6770\\u4f26"); box.dispatchEvent(new Event("input",{bubbles:true}));
      await sleep(200); box.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",bubbles:true}));
      const form=box.closest("form"); if(form) form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));
      await sleep(9000);
      return JSON.stringify({results:document.querySelectorAll("li[role=button]").length});
    })()`;
    const searchRes = await evalJs(searchExpr);
    out.steps.push({ step: "search", searchRes });

    // 点第一行起播
    const playExpr = `(async()=>{
      const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
      const row=document.querySelector("li[role=button]");
      if(!row) return JSON.stringify({err:"no-row"});
      row.click(); await sleep(16000);
      return JSON.stringify({picked:row.innerText.slice(0,50).replace(/\\n/g," | ")});
    })()`;
    const playRes = await evalJs(playExpr);
    out.steps.push({ step: "play", playRes });

    // 4) 首页播放条应显示当前歌词 + 可点
    const playing = await snap();
    out.steps.push({ step: "playing", ...playing });

    // 5) 点封面/歌词进入沉浸播放器层
    const openStage = await evalJs(`(async()=>{
      const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
      const b=[...document.querySelectorAll("button")].find(x=>(x.getAttribute("aria-label")||"").indexOf("\\u5c55\\u5f00")>=0);
      if(!b) return JSON.stringify({err:"no-open"});
      b.click(); await sleep(2500);
      return JSON.stringify({ok:true});
    })()`);
    out.steps.push({ step: "open-stage", openStage });
    const layer1 = await snap();
    out.steps.push({ step: "layer1-player", ...layer1 });

    // 6) 单击预览 → 歌词层
    const toLyric = await evalJs(`(async()=>{
      const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
      const stage=document.querySelector('[class*="z-[60]"]');
      if(!stage) return JSON.stringify({err:"no-stage"});
      const btn=[...stage.querySelectorAll("button")].find(b=>(b.innerText||"").indexOf("\\u6b63\\u5728\\u64ad\\u653e")>=0);
      if(btn){ btn.click(); await sleep(1200); return JSON.stringify({via:"preview"}); }
      const root=stage.querySelector(".stage-prop-root");
      if(root){ root.click(); await sleep(1200); return JSON.stringify({via:"stage"}); }
      return JSON.stringify({err:"no-entry"});
    })()`);
    out.steps.push({ step: "to-lyric", toLyric });
    const layer2 = await snap();
    out.steps.push({ step: "layer2-lyrics", ...layer2 });

    // 7) 返回：歌词层 → 播放器层
    const back1 = await evalJs(`(async()=>{
      const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
      const stage=document.querySelector('[class*="z-[60]"]');
      const hd=stage?stage.querySelector("header"):null;
      const b=hd?[...hd.querySelectorAll("button")][0]:null;
      if(b){ b.click(); await sleep(1200); return JSON.stringify({ok:true}); }
      return JSON.stringify({err:"no-back"});
    })()`).catch(()=> JSON.stringify({err:"back-eval-fail"}));
    out.steps.push({ step: "back-to-player", back1 });
    const layer1again = await snap();
    out.steps.push({ step: "layer1-again", ...layer1again });

    // 8) 再返回 → 关闭舞台回首页
    await evalJs(`(async()=>{
      const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
      const stage=document.querySelector('[class*="z-[60]"]');
      const hd=stage?stage.querySelector("header"):null;
      const b=hd?[...hd.querySelectorAll("button")][0]:null;
      if(b){ b.click(); await sleep(1200); }
      return JSON.stringify({ok:true});
    })()`).catch(()=>{});
    const homeAgain = await snap();
    out.steps.push({ step: "home-again", ...homeAgain });

    console.log(JSON.stringify(out, null, 2));
  } catch (e) {
    console.log(JSON.stringify({ err: String(e && e.stack || e) }));
  }
  process.exit(0);
};
ws.onerror = (e) => {
  console.log(JSON.stringify({ err: "ws-error:" + String(e && e.message || e) }));
  process.exit(1);
};
setTimeout(() => {
  console.log(JSON.stringify({ err: "timeout" }));
  process.exit(1);
}, 120000);