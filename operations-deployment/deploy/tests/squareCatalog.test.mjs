/**
 * 歌单广场 / 歌手专区 —— 上游接口直连与字段映射。
 *
 * 背景：App 端是静态导出，没有 /api 路由。旧实现直接 fetch('/api/music/playlists')
 * 与 '/api/music/artists'，在手机上拿到 404 页面导致三个入口全空。
 * 修复后组件走 catalogService → NeteaseAdapter 直连上游；这里锁定映射契约。
 */

import { register } from "node:module";
import { check, finish } from "./harness.mjs";

register(new URL("./aliasHooks.mjs", import.meta.url));

const calls = [];
let responder = () => ({ body: {} });

globalThis.fetch = async (input) => {
  const url = String(input);
  calls.push(url);
  const { body, status = 200 } = responder(url);
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
};

const { NeteaseAdapter } = await import("../../../src/lib/adapters/index.ts");

console.log("歌单广场");

calls.length = 0;
responder = () => ({
  body: {
    total: 2564,
    playlists: [
      {
        id: 6671216522,
        name: "精选华语歌单",
        coverImgUrl: "http://p1.music.126.net/a.jpg",
        playCount: 1774434,
        trackCount: 197,
        creator: { nickname: "音乐人A", avatarUrl: "//p2.music.126.net/b.jpg" },
        description: "描述",
        tags: ["华语", "流行"],
      },
    ],
  },
});

const square = await NeteaseAdapter.getPlaylistSquare("全部", 1, 24);
check("歌单请求命中分类/分页参数", calls[0].includes("cat=%E5%85%A8%E9%83%A8&order=hot&offset=0&limit=24"), true);
check("歌单总数透传", square.total, 2564);
check("歌单字段映射", square.playlists[0], {
  id: "6671216522",
  name: "精选华语歌单",
  cover: "https://p1.music.126.net/a.jpg",
  playCount: 1774434,
  trackCount: 197,
  creator: { nickname: "音乐人A", avatar: "https://p2.music.126.net/b.jpg" },
  description: "描述",
  tags: ["华语", "流行"],
});

const page3 = await (async () => {
  calls.length = 0;
  return NeteaseAdapter.getPlaylistSquare("流行", 3, 18);
})();
check("第二页偏移量 = (page-1)*limit", calls[0].includes("cat=%E6%B5%81%E8%A1%8C&order=hot&offset=36&limit=18"), true);
check("风格分页返回结构", page3.playlists.length, 1);

console.log("歌手专区");

calls.length = 0;
responder = () => ({
  body: {
    total: 84,
    more: true,
    artists: [
      {
        id: 3684,
        name: "林俊杰",
        picUrl: "http://p1.music.126.net/c.jpg",
        musicSize: 605,
        albumSize: 75,
        alias: ["JJ Lin"],
      },
    ],
  },
});

const top = await NeteaseAdapter.getArtistSquare("top", 1, 24);
check("热门歌手走 /api/artist/top", calls[0].includes("/api/artist/top?offset=0&limit=24"), true);
check("歌手字段映射（封面升 https）", top.artists[0], {
  id: "3684",
  name: "林俊杰",
  picUrl: "https://p1.music.126.net/c.jpg",
  musicSize: 605,
  albumSize: 75,
  alias: ["JJ Lin"],
});
check("hasMore 透传", top.hasMore, true);

calls.length = 0;
responder = () => ({
  body: {
    artists: [{ id: 1, name: "某歌手", img1v1Url: "//p3.music.126.net/d.jpg" }],
  },
});
const cat = await NeteaseAdapter.getArtistSquare("1001", 2, 24);
check("分类歌手走 /api/artist/list", calls[0].includes("/api/artist/list?categoryCode=1001&offset=24&limit=24"), true);
check("img1v1Url 兜底映射", cat.artists[0].picUrl, "https://p3.music.126.net/d.jpg");
check("无 total 无 more 时按实际条数计", cat.total, 1);
check("无 more 时 hasMore 为 false", cat.hasMore, false);

calls.length = 0;
responder = () => ({ body: "<!doctype html><html>404</html>" });
let threw = false;
try {
  await NeteaseAdapter.getPlaylistSquare("全部", 1, 24);
} catch {
  threw = true;
}
check("上游返回 HTML 时抛出可读错误", threw, true);

finish();
