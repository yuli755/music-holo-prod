/**
 * 网易云受限曲目查找 —— 解析规则测试
 *
 * 核心风险：歌手曲库里有大量同名翻唱（「晴天 / 某某」），
 * 匹配错就等于把翻唱当原唱播放。规则必须足够严格。
 */

import {
  normalizeTitle,
  pickArtist,
  pickSong,
} from "../../../src/lib/adapters/neteaseArtistLookup.ts";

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

console.log("受限曲目 · 标题归一化");
check("去括号", normalizeTitle("晴天 (Live)"), "晴天");
check("去标点", normalizeTitle("七里-香"), "七里香");

console.log("受限曲目 · 歌手筛选");
const artists = [
  { id: 6452, name: "周杰伦" },
  { id: 51128649, name: "周杰伦." },
  { id: 122200643, name: "Jay" },
];
check("挑出完全同名歌手", pickArtist(artists, "周杰伦")?.id, "6452");
check("不匹配近似名", pickArtist([{ id: 1, name: "周杰伦." }], "周杰伦"), null);
check("空列表", pickArtist([], "周杰伦"), null);
check("空名字", pickArtist(artists, ""), null);

console.log("受限曲目 · 歌曲精确匹配（核心）");
const song = (id, name, artistNames) => ({
  id,
  name,
  ar: artistNames.map((n) => ({ name: n })),
  dt: 269000,
});
const library = [
  song(1, "晴天 (Live)", ["周杰伦"]),
  song(2, "晴天", ["某翻唱歌手"]),
  song(186016, "晴天", ["周杰伦"]),
  song(4, "七里香", ["周杰伦"]),
];

const hit = pickSong(library, "晴天", "周杰伦");
check("找到原唱 ID", hit?.id, "186016");
check("返回正确标题", hit?.name, "晴天");
check("返回歌手", hit?.artist, "周杰伦");
check("时长秒数换算", hit?.duration, 269);

ok("不把翻唱当原唱", pickSong([song(2, "晴天", ["某翻唱歌手"])], "晴天", "周杰伦") === null);
ok("不匹配 Live 版（标题归一后仍含 Live 时严格比较）", pickSong([song(1, "晴天 (Live)", ["周杰伦"])], "晴天", "周杰伦") === null);

console.log("受限曲目 · 边界");
check("空曲库", pickSong([], "晴天", "周杰伦"), null);
check("空标题", pickSong(library, "", "周杰伦"), null);
check("非数组", pickSong({ songs: [] }, "晴天", "周杰伦"), null);
// 合唱：目标歌手是其中一位
const duet = [song(9, "屋顶", ["周杰伦", "温岚"])];
check("合唱可匹配", pickSong(duet, "屋顶", "周杰伦")?.id, "9");
check("缺 ar 字段时用 artists", pickSong([{ id: "5", name: "晴天", artists: [{ name: "周杰伦" }], duration: 269000 }], "晴天", "周杰伦")?.id, "5");
ok("缺时长时为 0", pickSong([{ id: 6, name: "晴天", ar: [{ name: "周杰伦" }] }], "晴天", "周杰伦")?.duration === 0);

console.log(`\n受限曲目查找: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
