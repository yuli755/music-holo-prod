/**
 * 目录采集矩阵探针
 * ------------------------------------------------------------------
 * 用途：把「有时取不到歌曲资料」变成可计数的失败分布。
 *
 * 两种模式：
 *   node    —— 在开发机上按与 App 相同的端点/Header 直连上游（基线）
 *   device  —— 通过 adb forward 的 CDP 端口注入到真机 WebView，
 *              优先走 CapacitorHttp（与 App 真实网络路径一致）
 *
 * 用法：
 *   node quality-verification/verify/probe-catalog-matrix.mjs node
 *   node quality-verification/verify/probe-catalog-matrix.mjs device [cdpPort] [rounds]
 *
 * 输出：reports/catalog-matrix-<mode>-<时间戳>.json + 控制台汇总
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MODE = (process.argv[2] || "node").toLowerCase();
const ARG2 = process.argv[3] || (MODE === "device" ? "9222" : "3");
const ARG3 = process.argv[4];
const ROUNDS = Math.max(1, Number(MODE === "device" ? ARG3 || "3" : ARG2) || 3);
const PORT = MODE === "device" ? ARG2 : "";
const TIMEOUT_MS = 15_000;

const KEYWORD = "周杰伦";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

/**
 * 端点清单。`count` 从响应体里推导「拿到了几条有效数据」，
 * 用于区分「HTTP 200 但业务失败」与「真的可用」。
 */
const ENDPOINTS = [
  {
    id: "netease.search",
    group: "目录",
    url: `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(KEYWORD)}&type=1&offset=0&limit=5`,
    headers: { Referer: "https://music.163.com/", "User-Agent": UA },
    count: (d) => d?.result?.songs?.length ?? 0,
  },
  {
    id: "netease.charts",
    group: "目录",
    url: "https://music.163.com/api/toplist",
    headers: { Referer: "https://music.163.com/", "User-Agent": UA },
    count: (d) => d?.list?.length ?? 0,
  },
  {
    id: "netease.detail",
    group: "目录",
    url: "https://music.163.com/api/song/detail?ids=%5B5257138%5D",
    headers: { Referer: "https://music.163.com/", "User-Agent": UA },
    count: (d) => d?.songs?.length ?? 0,
  },
  {
    id: "qq.search.shc",
    group: "目录",
    url: `https://shc.y.qq.com/soso/fcgi-bin/search_for_qq_cp?w=${encodeURIComponent(KEYWORD)}&format=json&p=1&n=5`,
    headers: { Referer: "https://y.qq.com/", "User-Agent": UA },
    count: (d) => d?.data?.song?.list?.length ?? 0,
  },
  {
    id: "qq.search.c",
    group: "目录",
    url: `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?p=1&n=5&w=${encodeURIComponent(KEYWORD)}&format=json`,
    headers: { Referer: "https://y.qq.com/", "User-Agent": UA },
    count: (d) => d?.data?.song?.list?.length ?? 0,
  },
  {
    id: "kugou.search",
    group: "目录",
    url: `http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(KEYWORD)}&page=1&pagesize=5&showtype=1`,
    headers: { "User-Agent": UA },
    count: (d) => d?.data?.info?.length ?? 0,
  },
  {
    id: "kuwo.search",
    group: "目录",
    url: `http://search.kuwo.cn/r.s?all=${encodeURIComponent(KEYWORD)}&pn=0&rn=5&ft=music&itemset=web_2013&client=kt&rformat=json&encoding=utf8`,
    headers: { "User-Agent": UA },
    count: (d) => d?.abslist?.length ?? 0,
  },
  {
    id: "channel.xinghai",
    group: "直链",
    url: `https://yy.zddyr.top/lx/api/?source=wy&name=${encodeURIComponent("屋顶")}&singer=${encodeURIComponent("周杰伦")}&songmid=5257138&interval=04:23&quality=320k`,
    headers: { "User-Agent": "lx-music-desktop" },
    count: (d) => (d?.url ? 1 : 0),
  },
  {
    id: "channel.gd.320",
    group: "直链",
    url: "https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=5257138&br=320",
    headers: { "User-Agent": UA },
    count: (d) => (d?.url ? 1 : 0),
  },
  {
    id: "channel.gd.740",
    group: "直链",
    url: "https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=5257138&br=740",
    headers: { "User-Agent": UA },
    count: (d) => (d?.url ? 1 : 0),
  },
];

/** 宽松解析：酷我返回单引号 JSON，两个通道都可能回 HTML 错误页 */
function parseLoose(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed || trimmed.startsWith("<")) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    try {
      return JSON.parse(trimmed.replace(/'/g, '"'));
    } catch {
      return null;
    }
  }
}

/* ============================ node 模式 ============================ */

async function probeNode(spec) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(spec.url, {
      headers: spec.headers,
      cache: "no-store",
      signal: controller.signal,
    });
    const text = await res.text();
    const data = parseLoose(text);
    return {
      id: spec.id,
      group: spec.group,
      transport: "fetch",
      status: res.status,
      httpOk: res.ok,
      ms: Date.now() - started,
      count: data ? spec.count(data) : 0,
      ok: res.ok && !!data && spec.count(data) > 0,
      error: !res.ok ? `HTTP ${res.status}` : data ? undefined : "非 JSON 响应",
    };
  } catch (err) {
    return {
      id: spec.id,
      group: spec.group,
      transport: "fetch",
      status: 0,
      httpOk: false,
      ms: Date.now() - started,
      count: 0,
      ok: false,
      error: err?.name === "AbortError" ? "超时" : err?.message || String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ============================ device 模式 ============================ */

async function probeDevice() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const target = list.find((t) => t.type === "page");
  if (!target) throw new Error(`未找到真机 WebView 页面（先 adb forward tcp:${PORT} localabstract:webview_devtools_remote_<pid>）`);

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

  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result?.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || "页面执行异常");
    }
    return result?.result?.value;
  };

  const specLiteral = JSON.stringify(
    ENDPOINTS.map((e) => ({ id: e.id, group: e.group, url: e.url, headers: e.headers }))
  );
  const expression = `(async () => {
    const specs = ${specLiteral};
    const loose = (text) => {
      const t = String(text ?? "").trim();
      if (!t || t.startsWith("<")) return null;
      try { return JSON.parse(t); } catch {}
      try { return JSON.parse(t.replace(/'/g, '"')); } catch {}
      return null;
    };
    const counts = {
      "netease.search": d => d?.result?.songs?.length ?? 0,
      "netease.charts": d => d?.list?.length ?? 0,
      "netease.detail": d => d?.songs?.length ?? 0,
      "qq.search.shc": d => d?.data?.song?.list?.length ?? 0,
      "qq.search.c": d => d?.data?.song?.list?.length ?? 0,
      "kugou.search": d => d?.data?.info?.length ?? 0,
      "kuwo.search": d => d?.abslist?.length ?? 0,
      "channel.xinghai": d => (d?.url ? 1 : 0),
      "channel.gd.320": d => (d?.url ? 1 : 0),
      "channel.gd.740": d => (d?.url ? 1 : 0),
    };
    const native = globalThis.Capacitor?.Plugins?.CapacitorHttp;
    const out = [];
    for (const spec of specs) {
      const started = Date.now();
      try {
        let status = 0, text = "", transport = native ? "CapacitorHttp" : "fetch";
        if (native) {
          const r = await native.request({ url: spec.url, method: "GET", headers: spec.headers, connectTimeout: 12000, readTimeout: 15000, responseType: "text" });
          status = r.status || 0;
          text = typeof r.data === "string" ? r.data : JSON.stringify(r.data ?? "");
        } else {
          const r = await fetch(spec.url, { headers: spec.headers, cache: "no-store" });
          status = r.status;
          text = await r.text();
        }
        const data = loose(text);
        const count = data ? (counts[spec.id]?.(data) ?? 0) : 0;
        out.push({ id: spec.id, group: spec.group, transport, status, httpOk: status >= 200 && status < 300, ms: Date.now() - started, count, ok: status >= 200 && status < 300 && count > 0, error: data ? undefined : "非 JSON 响应" });
      } catch (err) {
        out.push({ id: spec.id, group: spec.group, transport: native ? "CapacitorHttp" : "fetch", status: 0, httpOk: false, ms: Date.now() - started, count: 0, ok: false, error: String(err?.message || err) });
      }
    }
    return out;
  })()`;

  const rows = await evaluate(expression);
  ws.close();
  return rows;
}

/* ============================ 主流程 ============================ */

const all = [];
if (MODE === "device") {
  for (let round = 1; round <= ROUNDS; round++) {
    const rows = await probeDevice();
    rows.forEach((r) => all.push({ ...r, round }));
    console.log(`第 ${round}/${ROUNDS} 轮完成`);
  }
} else {
  for (let round = 1; round <= ROUNDS; round++) {
    for (const spec of ENDPOINTS) {
      all.push({ ...(await probeNode(spec)), round });
    }
    console.log(`第 ${round}/${ROUNDS} 轮完成`);
  }
}

/* ============================ 汇总 ============================ */

const byId = new Map();
for (const row of all) {
  const slot = byId.get(row.id) || { id: row.id, group: row.group, total: 0, ok: 0, counts: [], ms: [], errors: [] };
  slot.total += 1;
  if (row.ok) slot.ok += 1;
  slot.counts.push(row.count);
  slot.ms.push(row.ms);
  if (row.error) slot.errors.push(row.error);
  byId.set(row.id, slot);
}

const summary = [...byId.values()].map((s) => ({
  id: s.id,
  group: s.group,
  success: `${s.ok}/${s.total}`,
  rate: `${Math.round((s.ok / s.total) * 100)}%`,
  avgMs: Math.round(s.ms.reduce((a, b) => a + b, 0) / s.ms.length),
  maxMs: Math.max(...s.ms),
  zeroCount: s.counts.filter((c) => c === 0).length,
  errors: [...new Set(s.errors)].slice(0, 3),
}));

console.table(summary);

const report = {
  mode: MODE,
  rounds: ROUNDS,
  startedAt: new Date().toISOString(),
  keyword: KEYWORD,
  summary,
  rows: all,
};
const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, "reports");
mkdirSync(dir, { recursive: true });
const file = join(dir, `catalog-matrix-${MODE}-${Date.now()}.json`);
writeFileSync(file, JSON.stringify(report, null, 2), "utf8");
console.log(`报告已写入: ${file}`);

const failed = summary.filter((s) => s.rate !== "100%");
process.exit(failed.length ? 1 : 0);
