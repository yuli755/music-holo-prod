/**
 * App 端本地存储：容量自愈与备份恢复 · 单测
 * ------------------------------------------------------------------
 * App 内（无服务端模式）收藏、歌单、历史全部只存在 WebView 的 localStorage。
 * 这里钉死两件事：
 *   1. 写满配额时必须自愈并保住歌单/收藏，而不是静默丢数据；
 *   2. 导出的备份能完整恢复，且合并模式不会删掉用户现有数据。
 *
 * 运行：node --experimental-strip-types --no-warnings operations-deployment/deploy/tests/appLocalStore.test.mjs
 */

/* ---------- localStorage 替身（可注入配额上限） ---------- */

let quotaBytes = Infinity;
const storage = new Map();

function usedBytes() {
  let total = 0;
  for (const [k, v] of storage) total += k.length + v.length;
  return total;
}

globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => {
    const value = String(v);
    const projected = usedBytes() - (storage.has(k) ? k.length + storage.get(k).length : 0) + k.length + value.length;
    if (projected > quotaBytes) {
      const err = new Error("quota exceeded");
      err.name = "QuotaExceededError";
      throw err;
    }
    storage.set(k, value);
  },
  removeItem: (k) => storage.delete(k),
  clear: () => storage.clear(),
};

const { appLocalStore } = await import("../../../src/lib/appLocalStore.ts");

let passed = 0;
let failed = 0;

function check(name, actual, expected) {
  if (Object.is(actual, expected)) {
    passed++;
  } else {
    failed++;
    console.log(`  失败: ${name}\n    期望 ${expected}，实际 ${actual}`);
  }
}

const track = (id, name = `曲目${id}`) => ({
  id: String(id),
  platformId: "netease",
  name,
  artists: [{ name: "测试歌手" }],
});

function reset() {
  storage.clear();
  quotaBytes = Infinity;
}

/* ---------- 基础读写 ---------- */

console.log("收藏与歌单基础读写");

reset();
check("初始收藏为空", appLocalStore.favorites().length, 0);
check("收藏返回 true 表示已加入", appLocalStore.toggleFavorite(track(1)), true);
check("收藏后数量为 1", appLocalStore.favorites().length, 1);
check("再次切换返回 false 表示已移除", appLocalStore.toggleFavorite(track(1)), false);
check("移除后数量归零", appLocalStore.favorites().length, 0);

reset();
const pl = appLocalStore.createPlaylist("我的歌单");
check("建歌单后数量为 1", appLocalStore.playlists().length, 1);
check("加入歌单成功", appLocalStore.addToPlaylist(pl.id, track(1)), true);
check("重复加入同一首被拒", appLocalStore.addToPlaylist(pl.id, track(1)), false);
check("歌单内曲目数为 1", appLocalStore.playlist(pl.id).tracks.length, 1);
check("往不存在的歌单加入返回 false", appLocalStore.addToPlaylist(999999, track(2)), false);

/* ---------- 损坏数据恢复 ---------- */

console.log("损坏数据不得导致崩溃");

reset();
storage.set("music-holo-app-favorites", "{这不是合法 JSON");
check("收藏 JSON 损坏时回退空数组", appLocalStore.favorites().length, 0);

storage.set("music-holo-app-playlists", "null");
check("歌单为 null 时回退空数组", appLocalStore.playlists().length, 0);

/* ---------- 配额超限自愈（本次加固的核心） ---------- */

console.log("写满配额时自愈，优先保住歌单与收藏");

reset();
// 先塞满 120 条历史
for (let i = 0; i < 120; i++) appLocalStore.recordPlay(track(i));
const histBefore = appLocalStore.history().length;
check("历史已累积 120 条", histBefore, 120);

// 把配额收紧到当前占用，再写收藏：必须靠裁剪历史腾出空间
quotaBytes = usedBytes();
const favOk = appLocalStore.toggleFavorite(track(9001));
check("配额已满仍能写入收藏", favOk, true);
check("收藏真的落盘了", appLocalStore.favorites().length, 1);
check("历史被裁剪以腾空间", appLocalStore.history().length <= 50, true);

/* ---------- 导出与恢复 ---------- */

console.log("导出备份与恢复");

reset();
appLocalStore.toggleFavorite(track(1, "收藏甲"));
appLocalStore.toggleFavorite(track(2, "收藏乙"));
const myList = appLocalStore.createPlaylist("出行歌单");
appLocalStore.addToPlaylist(myList.id, track(3));
appLocalStore.recordPlay(track(4));

const backup = appLocalStore.exportBackup();
check("备份版本号为 1", backup.version, 1);
check("备份含 2 首收藏", backup.favorites.length, 2);
check("备份含 1 个歌单", backup.playlists.length, 1);
check("备份含 1 条历史", backup.history.length, 1);
check("备份带导出时间", typeof backup.exportedAt === "string" && backup.exportedAt.length > 0, true);

// 覆盖模式：清空后完整还原
reset();
check("清空后收藏为空", appLocalStore.favorites().length, 0);
const restored = appLocalStore.importBackup(backup, "overwrite");
check("恢复返回成功", restored.success, true);
check("覆盖恢复后收藏为 2", appLocalStore.favorites().length, 2);
check("覆盖恢复后歌单为 1", appLocalStore.playlists().length, 1);
check("恢复的歌单内曲目在场", appLocalStore.playlists()[0].tracks.length, 1);

// 合并模式：绝不能删掉用户现有数据
reset();
appLocalStore.toggleFavorite(track(77, "本机独有收藏"));
appLocalStore.createPlaylist("本机独有歌单");
const merged = appLocalStore.importBackup(backup, "merge");
check("合并恢复返回成功", merged.success, true);
check("合并后收藏 = 本机 1 + 备份 2", appLocalStore.favorites().length, 3);
check("合并后歌单 = 本机 1 + 备份 1", appLocalStore.playlists().length, 2);
check(
  "本机独有收藏仍在",
  appLocalStore.favorites().some((t) => t.id === "77"),
  true
);

// 合并模式去重：同一首歌不应出现两份
reset();
appLocalStore.toggleFavorite(track(1, "收藏甲"));
appLocalStore.importBackup(backup, "merge");
check("同 id 收藏合并后不重复", appLocalStore.favorites().filter((t) => t.id === "1").length, 1);

/* ---------- 非法备份输入 ---------- */

console.log("非法备份输入不得写坏现有数据");

reset();
appLocalStore.toggleFavorite(track(5));
check("传 null 返回失败", appLocalStore.importBackup(null).success, false);
check("传字符串返回失败", appLocalStore.importBackup("不是对象").success, false);
check("非法输入后原有收藏未被破坏", appLocalStore.favorites().length, 1);

const partial = appLocalStore.importBackup({ version: 1 }, "overwrite");
check("缺字段的备份按空集合处理且不抛错", partial.success, true);

// 手工编辑过的备份：缺 id / platformId 的脏条目必须被丢掉，
// 否则 id() 会给它们拼出同一个 "undefined:undefined"，不同歌互相覆盖
reset();
const dirty = appLocalStore.importBackup(
  {
    version: 1,
    favorites: [track(1), { name: "没有 id" }, null, { id: "2" }, track(3)],
    playlists: [
      { id: 10, name: "含脏曲目的歌单", tracks: [track(4), { name: "坏曲目" }] },
      null,
    ],
  },
  "overwrite"
);
check("脏备份仍返回成功", dirty.success, true);
check("只保留合法收藏（2 首）", appLocalStore.favorites().length, 2);
check("歌单内脏曲目被剔除", appLocalStore.playlists()[0].tracks.length, 1);
check("null 歌单条目被剔除", appLocalStore.playlists().length, 1);

// 歌单 id 撞车时重新发号，且必须是整数
reset();
appLocalStore.createPlaylist("已存在");
const existingId = appLocalStore.playlists()[0].id;
appLocalStore.importBackup(
  { version: 1, playlists: [{ id: existingId, name: "来自备份的同 id 歌单", tracks: [] }] },
  "merge"
);
const ids = appLocalStore.playlists().map((p) => p.id);
check("撞车后歌单总数为 2", ids.length, 2);
check("两个歌单 id 不相同", new Set(ids).size, 2);
check("重新发的 id 仍是整数", ids.every(Number.isInteger), true);

/* ---------- 历史记录批量删除（多选编辑） ---------- */

console.log("历史记录批量删除");

reset();
appLocalStore.recordPlay(track(1));
appLocalStore.recordPlay(track(2));
appLocalStore.recordPlay(track(3));
check("删除前历史为 3 条", appLocalStore.history().length, 3);

const removed = appLocalStore.removeHistory([track(1), track(2)]);
check("批量删除返回删除条数 2", removed, 2);
check("删除后历史剩 1 条", appLocalStore.history().length, 1);
check("被删曲目已不在历史", appLocalStore.history().some((t) => t.id === "1"), false);

// 删除不存在的曲目：返回 0，不破坏现有数据
const removedMissing = appLocalStore.removeHistory([track(999)]);
check("删除不存在的曲目返回 0", removedMissing, 0);
check("删除不存在曲目不影响现有历史", appLocalStore.history().length, 1);

// 空数组：无操作
const removedEmpty = appLocalStore.removeHistory([]);
check("空数组删除返回 0", removedEmpty, 0);

console.log(`\n结果: ${passed} 通过 / ${failed} 失败\n`);
if (failed > 0) process.exit(1);
