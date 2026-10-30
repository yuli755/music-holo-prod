/* Music Holo Service Worker
 * ------------------------------------------------------------------
 * 定位：只做「离线外壳 + 音頻流稳定」的最小 PWA，绝不缓存业务数据。
 *
 * 设计红线（与产品核心业务强相关）：
 * 1. 音频代理流（/api/music/proxy）与解析/搜索等 API 完全不走 SW：
 *    - 流媒体走 SW 会被双层缓冲，锁屏/切后台.Seek 行为可能被破坏；
 *    - 解析直链只有几分钟有效期，缓存等于播放坏链。
 * 2. 导航请求 network-first：离线时回落缓存的壳（SPA 一页，够用）。
 * 3. 静态资源 stale-while-revalidate：二次进入秒开，同时后台更新。
 * 4. 版本号随部署递增，activate 时清理全部旧缓存。
 */
const VERSION = "music-holo-sw-v1";
const SHELL_CACHE = `${VERSION}-shell`;
const STATIC_CACHE = `${VERSION}-static`;

const SHELL_URLS = ["/", "/manifest.json", "/icon.svg", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 核心业务红线：音频流 / 解析 / 搜索 / 歌词等 API 一律直连，绝不经 SW
  if (url.pathname.startsWith("/api/")) return;

  // 页面导航：network-first，离线回落壳缓存
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put("/", copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match("/").then((r) => r || Response.error()))
    );
    return;
  }

  // 同源静态资源：stale-while-revalidate
  const cached = caches.match(req);
  event.respondWith(
    cached.then((hit) => {
      const net = fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => hit || Response.error());
      return hit || net;
    })
  );
});
