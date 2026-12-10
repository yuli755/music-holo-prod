/**
 * 生产上线前 · 全 API 冒烟（零依赖，node 直跑）
 * BASE 环境变量切换验证环境（默认 :3001 生产容器）。
 * GET 类逐个真打；POST 类参数取自 search 的真实曲目。
 * 认证写接口只验证「未授权时正确拒绝 401」，不做写操作（避免污染生产数据）。
 */
const BASE = process.env.BASE || "http://localhost:3001";

const out = [];
const ok = (n, pass, x = "") => out.push(`${pass ? "PASS" : "FAIL"} ${n}${x ? " :: " + x : ""}`);

async function hit(name, method, path, body, expect = [200]) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    const ms = Date.now() - t0;
    const ct = res.headers.get("content-type") || "";
    let brief = "";
    if (ct.includes("json")) {
      const j = await res.json().catch(() => null);
      brief = JSON.stringify(j).slice(0, 90);
    } else brief = (await res.text().catch(() => "")).slice(0, 60);
    const pass = expect.includes(res.status);
    ok(name, pass, `${method} ${res.status} ${ms}ms ${brief}`);
    return { status: res.status, ms };
  } catch (e) {
    ok(name, false, `${method} ERR ${String(e).slice(0, 90)}`);
    return null;
  }
}

console.log(`\n=== API 冒烟 @ ${BASE} ===\n`);

/* ---------- 健康 ---------- */
const h = await hit("health（DB 探活）", "GET", "/api/health");
if (!h || h.status !== 200) console.log("!! 数据库或应用未就绪，后续仍继续");

/* ---------- 搜索（拿后续 POST 用例的真实曲目） ---------- */
let sample = null;
const sr = await fetch(BASE + "/api/music/search?keyword=" + encodeURIComponent("海阔天空") + "&platform=netease&pageSize=5", { signal: AbortSignal.timeout(30000) });
const sj = await sr.json().catch(() => null);
ok("search GET", sr.status === 200 && sj?.success && Array.isArray(sj.data) && sj.data.length > 0, `HTTP ${sr.status} n=${sj?.data?.length ?? 0}`);
if (sj?.data?.[0]) {
  const d = sj.data[0];
  sample = { id: String(d.id), platform: d.platform || "netease", name: d.name, artist: d.artist, album: d.album, duration: d.duration, picUrl: d.picUrl, nativeParams: d.nativeParams };
}
if (!sample) { ok("search 提供 POST 用例样本", false, "无样本，跳过 POST 组"); }

/* ---------- 其余 GET ---------- */
const ids = sample ? await hit("charts GET", "GET", "/api/music/charts?platform=netease") : await hit("charts GET", "GET", "/api/music/charts?platform=netease");
await hit("playlists GET", "GET", "/api/music/playlists?limit=12");
await hit("artist GET（Beyond）", "GET", "/api/music/artist?name=" + encodeURIComponent("Beyond"));
await hit("artists GET", "GET", "/api/music/artists?category=top&limit=12");
await hit("album GET", "GET", "/api/music/album?id=" + encodeURIComponent(String(sample?.nativeParams?.albumId || "")));
await hit("sources GET", "GET", "/api/sources");
await hit("auth GET", "GET", "/api/auth");
await hit("user GET（未登录应 401）", "GET", "/api/user?type=history", null, [401]);

/* ---------- img 代理（白名单 + SSRF 拒绝） ---------- */
// 字段实名是 picUrl（不是 artwork/cover）——用真实封面测白名单放行
const imgOk = sample?.picUrl || "https://picsum.photos/200";
await hit("img 代理（白名单图床）", "GET", "/api/img?u=" + encodeURIComponent(String(imgOk).replace(/^http:/, "https:")));
await hit("img 代理拒绝内网", "GET", "/api/img?u=" + encodeURIComponent("http://127.0.0.1:5432/x"), null, [403]);
await hit("img 代理拒绝非白名单域", "GET", "/api/img?u=" + encodeURIComponent("http://evil.example.com/x"), null, [403]);

/* ---------- proxy 音频流（Range/SSRF/限流护栏） ---------- */
await hit("proxy 拒绝内网", "GET", "/api/music/proxy?url=" + encodeURIComponent("http://127.0.0.1:9/m"), null, [403]);
await hit("proxy 拒绝缺参", "GET", "/api/music/proxy", null, [400]);

/* ---------- POST 组（用真实曲目） ---------- */
if (sample) {
  await hit("lyric POST", "POST", "/api/music/lyric", { musicInfo: sample });
  await hit("comments POST", "POST", "/api/music/comments", { musicInfo: sample, limit: 5 });
  await hit("alternates POST", "POST", "/api/music/alternates", { musicInfo: sample, exclude: [] });
  await hit("resolve POST（正式音源解析）", "POST", "/api/sources/resolve", { musicInfo: sample, quality: "128k" });
}
// 未登录时歌单导入先做鉴权（401），避免用户干等一次完整的上游抓取；已登录才校验参数（400）
await hit("playlist-import POST 未登录应 401（先鉴权）", "POST", "/api/music/playlist-import", {}, [401]);
await hit("comments POST 缺参应 400", "POST", "/api/music/comments", {}, [400]);

/* ---------- 管理员写接口：未授权必须被拒 ---------- */
await hit("sources POST 无令牌应 401", "POST", "/api/sources", { name: "x", code: "y" }, [401]);
await hit("sources DELETE 无令牌应 401", "DELETE", "/api/sources?id=1", null, [401]);
await hit("sources import 无令牌应 401", "POST", "/api/sources/import", { url: "http://x" }, [401]);
/* RCE 闸门：resolve 的 customCode（直注服务端执行脚本）必须持令牌 */
if (sample) await hit("resolve customCode 无令牌应 401（RCE 闸门）", "POST", "/api/sources/resolve", { musicInfo: sample, customCode: "x=1" }, [401]);

/* ---------- 未知路由应 404 而非 500 ---------- */
await hit("未知 API 路径 404", "GET", "/api/__nope__", null, [404]);

console.log(out.join("\n"));
const fails = out.filter((l) => l.startsWith("FAIL"));
console.log(`\n=== ${out.length - fails.length}/${out.length} 通过 @ ${BASE} ===`);
if (fails.length) { console.log("失败明细："); fails.forEach((f) => console.log("  " + f)); }
process.exit(fails.length ? 1 : 0);
