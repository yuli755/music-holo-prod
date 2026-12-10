/**
 * 酷狗歌手资料 —— 解析规则测试
 *
 * 核心风险：酷狗搜索含大量同名山寨账号（「李荣浩乐团全体成员」
 * 「广西李荣浩」「李荣浩fm」）。挑错人 = 展示别人的简介和歌曲。
 */

import {
  kugouImage,
  pickSinger,
  normalizeArtistInfo,
  normalizeHotSongs,
  normalizeAlbums,
  normalizeAlbumTracks,
} from "../../../src/lib/adapters/kugouArtist.ts";

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = Object.is(actual, expected);
  if (ok) pass += 1;
  else {
    fail += 1;
    console.log(`  失败: ${name}\n    期望 ${JSON.stringify(expected)}\n    实际 ${JSON.stringify(actual)}`);
  }
}

function ok(name, cond, detail = "") {
  if (cond) pass += 1;
  else {
    fail += 1;
    console.log(`  失败: ${name}${detail ? ` :: ${detail}` : ""}`);
  }
}

console.log("酷狗歌手 · 头像尺寸");
check("{size} 替换", kugouImage("http://a/{size}/b.jpg", 240), "http://a/240/b.jpg");
check("默认尺寸 240", kugouImage("http://a/{size}/b.jpg"), "http://a/240/b.jpg");
check("空值", kugouImage(""), "");
check("无占位符原样返回", kugouImage("http://a/b.jpg"), "http://a/b.jpg");

console.log("酷狗歌手 · 同名干扰筛选（核心）");
const candidates = [
  { singername: "李荣浩乐团全体成员", singerid: 954725 },
  { singername: "广西李荣浩", singerid: 5319380 },
  { singername: "李荣浩", singerid: 93475 },
  { singername: "李荣浩fm", singerid: 7021147 },
];
const picked = pickSinger(candidates, "李荣浩");
check("挑出完全同名者", picked?.id, "93475");
check("名字保持原样", picked?.name, "李荣浩");

check(
  "无完全同名时退化为包含匹配",
  pickSinger([{ singername: "李荣浩乐团", singerid: 1 }], "李荣浩")?.id,
  "1"
);
check("完全不匹配返回 null", pickSinger([{ singername: "周杰伦", singerid: 2 }], "李荣浩"), null);
check("空列表返回 null", pickSinger([], "李荣浩"), null);
check("非数组返回 null", pickSinger({ info: [] }, "李荣浩"), null);
check("空名字返回 null", pickSinger(candidates, ""), null);
check(
  "跳过缺 id 的候选",
  pickSinger([{ singername: "李荣浩", singerid: "" }, { singername: "李荣浩", singerid: "9" }], "李荣浩")?.id,
  "9"
);
check(
  "大小写不敏感",
  pickSinger([{ singername: "JayChou", singerid: "7" }], "jaychou")?.id,
  "7"
);

console.log("酷狗歌手 · 详情规范化");
const info = normalizeArtistInfo({
  singerid: 93475,
  singername: "李荣浩",
  profile: "李荣浩，中国流行乐男歌手…",
  songcount: 609,
  albumcount: 36,
  imgurl: "http://s/{size}/a.jpg",
});
check("id", info?.id, "93475");
check("名字", info?.name, "李荣浩");
check("歌曲数", info?.musicSize, 609);
check("专辑数", info?.albumSize, 36);
check("头像尺寸已替换", info?.avatar, "http://s/240/a.jpg");
ok("简介保留", (info?.briefDesc || "").includes("中国流行乐男歌手"));

check("缺 singerid 返回 null", normalizeArtistInfo({ singername: "x" }), null);
check("非对象返回 null", normalizeArtistInfo(null), null);
const sparse = normalizeArtistInfo({ singerid: 1 });
check("缺名字兜底", sparse?.name, "未知歌手");
check("缺计数为 0", sparse?.musicSize, 0);
check("字符串计数转数字", normalizeArtistInfo({ singerid: 1, songcount: "12" })?.musicSize, 12);
ok("简介去首尾空白", normalizeArtistInfo({ singerid: 1, profile: "  简介  " })?.briefDesc === "简介");

console.log("酷狗歌手 · 热门歌曲");
const songs = normalizeHotSongs([
  { hash: "ABC", songname: "老街", duration: 318, album_id: "123" },
  { hash: "", songname: "无效", duration: 1 },
  { hash: "DEF", songname: "模特", duration: 306 },
]);
check("过滤无 hash 的条目", songs.length, 2);
check("保留歌名", songs[0].name, "老街");
check("保留时长", songs[0].duration, 318);
check("保留专辑", songs[0].albumId, "123");
check("空列表", normalizeHotSongs([]).length, 0);
check("非数组", normalizeHotSongs(null).length, 0);

console.log("酷狗歌手 · 专辑列表");
const albums = normalizeAlbums([
  { albumid: 106374641, albumname: "黑马", imgurl: "http://a/{size}/c.jpg", songcount: 10, publishtime: "2024-10-18 00:00:00" },
  { albumid: "", albumname: "无 id", songcount: 1 },
  { albumid: 2, albumname: "", songcount: 1 },
]);
check("过滤缺 id/名字的专辑", albums.length, 1);
check("保留专辑名", albums[0].name, "黑马");
check("保有曲目数", albums[0].size, 10);
check("封面替换尺寸", albums[0].cover, "http://a/240/c.jpg");
ok("发布时间解析为时间戳", albums[0].publishTime > 0, `got ${albums[0].publishTime}`);
check("空列表", normalizeAlbums([]).length, 0);
check("非数组", normalizeAlbums(null).length, 0);
check("非法时间兜底为 0", normalizeAlbums([{ albumid: 1, albumname: "x", publishtime: "bad" }])[0].publishTime, 0);

console.log("酷狗歌手 · 专辑曲目");
const tracks = normalizeAlbumTracks([
  { hash: "5C09E5", songname: "恋人", duration: 275, album_id: 106374641, singername: "李荣浩" },
  { hash: "", songname: "无 hash" },
  { hash: "ABC", filename: "老街 - 李荣浩" },
]);
check("过滤无 hash 曲目", tracks.length, 2);
check("保留曲名", tracks[0].name, "恋人");
check("保留时长", tracks[0].duration, 275);
check("保留歌手", tracks[0].singer, "李荣浩");
check("缺 songname 时回退 filename", tracks[1].name, "老街 - 李荣浩");
check("空列表", normalizeAlbumTracks([]).length, 0);
check("非数组", normalizeAlbumTracks(undefined).length, 0);

console.log(`\n酷狗歌手: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
