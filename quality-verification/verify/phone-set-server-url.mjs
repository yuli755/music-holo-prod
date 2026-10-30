/**
 * 真机 App「启动地址」切换工具
 * ==================================================================
 * 用途：把手机 App 的启动地址改到指定服务器并立即跳转，用于在不重新打包
 * APK 的前提下把真机切到开发环境（或在隧道域名变更后救回 App）。
 *
 * 写的是 localStorage 键 `music-holo-server-url-v1`——与设置页
 * 「关于 · 排障 → 启动地址」以及 useServerUrlSelfHeal 自愈逻辑同一个键，
 * 所以这里写完等价于用户在设置里手输了一遍。
 *
 * 前置：adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>
 * 用法：node quality-verification/verify/phone-set-server-url.mjs http://192.168.0.195:3211
 *       node quality-verification/verify/phone-set-server-url.mjs            # 只读当前状态
 *       node quality-verification/verify/phone-set-server-url.mjs <url> --force   # 跳过页内探活
 *       node quality-verification/verify/phone-set-server-url.mjs --reset        # 清空，回到 APK 内置地址
 *
 * --force 的用处：当前页面在 https 源（隧道）上时，页内 fetch 一个 http
 * 地址会被**混合内容策略**拦掉，探活必然失败——哪怕该地址实际可达。
 * 此时请先用 adb shell curl 独立证明可达，再带 --force 跳过页内探活。
 *
 * --reset 很重要：若之前把地址设成 http://localhost:3211（靠 `adb reverse`
 * 才通），一旦拔线/断开 reverse，App 下次打开就是白屏。收工前务必 --reset。
 */
const PORT = process.env.CDP_PORT || "9222";
const argv = process.argv.slice(2);
const reset = argv.includes("--reset");
const force = argv.includes("--force");
const wanted = reset ? "" : argv.find((a) => !a.startsWith("--")) || "";

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find((t) => t.type === "page");
if (!target) {
  console.error("未找到真机 WebView 页面（先跑 adb forward）");
  process.exit(1);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(String(event.data));
  const slot = pending.get(msg.id);
  if (!slot) return;
  pending.delete(msg.id);
  if (msg.error) slot.reject(new Error(JSON.stringify(msg.error)));
  else slot.resolve(msg.result);
});
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) =>
  (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;

console.log("当前页面地址: " + (await evaluate("location.href")));
console.log("已存启动地址: " + JSON.stringify(await evaluate(`localStorage.getItem("music-holo-server-url-v1")`)));

if (reset) {
  await evaluate(`localStorage.removeItem("music-holo-server-url-v1")`);
  console.log("已清空启动地址：下次冷启动回到 APK 内置地址");
}

if (wanted) {
  // 先探活再跳：避免写进一个打不开的地址把 App 带进死路（与 useServerUrlSelfHeal 同策略）
  const alive = force
    ? "200 (--force 跳过页内探活)"
    : await evaluate(
        `(async()=>{try{const c=new AbortController();setTimeout(()=>c.abort(),5000);const r=await fetch(${JSON.stringify(wanted + "/api/health")},{signal:c.signal,cache:"no-store"});return r.status+" "+await r.text()}catch(e){return "DEAD "+e.name}})()`,
      );
  console.log(`目标探活: ${wanted} => ${alive}`);
  if (String(alive).startsWith("200")) {
    await evaluate(`localStorage.setItem("music-holo-server-url-v1",${JSON.stringify(wanted)})`);
    console.log("已写入启动地址，正在跳转…");
    await evaluate(`(location.replace(${JSON.stringify(wanted)}),"ok")`);
  } else {
    console.error("目标不可达，未改动启动地址");
    ws.close();
    process.exit(1);
  }
}
ws.close();
