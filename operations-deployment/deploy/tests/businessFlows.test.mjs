import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { register } from 'node:module';

register('./aliasHooks.mjs', import.meta.url);
const storage = new Map();
let rejectWrites = false;
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => {
    if (rejectWrites) throw Object.assign(new Error('quota exceeded'), { name: 'QuotaExceededError' });
    storage.set(key, String(value));
  },
  removeItem: (key) => storage.delete(key),
};
const { Capacitor } = await import('@capacitor/core');
Capacitor.isNativePlatform = () => true;
const { appFetch, readLocalAuth, writeLocalAuth, localPasswordHash } = await import('../../../src/lib/appRuntime.ts');
const { appLocalStore } = await import('../../../src/lib/appLocalStore.ts');
const { libraryService, playlistImportService } = await import('../../../src/lib/services/index.ts');
const track = (id, name = `歌曲${id}`, platformId = 'netease') => ({ id: String(id), platformId, name, artists: [{ name: '审计歌手' }] });
const auth = async (body) => {
  const response = await appFetch('/api/auth', { method: 'POST', body: JSON.stringify(body) });
  return { status: response.status, ...await response.json() };
};
const account = () => writeLocalAuth({ authenticated: true, user: { id: 0, username: 'audit', displayName: '保留昵称', isAdmin: false }, passwordHash: localPasswordHash('before123') });
let apiRequests;
beforeEach(() => {
  storage.clear(); rejectWrites = false; apiRequests = [];
  globalThis.fetch = async (url) => {
    apiRequests.push(String(url));
    if (String(url).includes('/api/v6/playlist/detail')) return Response.json({ playlist: { id: 123456, name: '导入验证歌单', trackCount: 2, trackIds: [{ id: 1 }, { id: 2 }], tracks: [1, 2].map(id => ({ id, name: `歌曲${id}`, ar: [{ name: '审计歌手' }], al: { name: '审计专辑' }, dt: 180000 })) } });
    throw new Error(`APK must not call server route: ${url}`);
  };
});

test('Android 退出只结束会话，保留账号并可再次登录且不覆盖昵称', async () => {
  account();
  assert.equal((await auth({ action: 'logout' })).success, true);
  assert.equal(readLocalAuth().authenticated, false);
  assert.equal(readLocalAuth().user?.username, 'audit');
  assert.equal((await appFetch('/api/auth').then(r => r.json())).data, null);
  const result = await auth({ action: 'login', username: 'audit', password: 'before123' });
  assert.equal(result.success, true);
  assert.equal(result.data.displayName, '保留昵称');
});

test('Android 注册执行用户名/密码校验并拒绝覆盖已退出的账号', async () => {
  assert.equal((await auth({ action: 'register', username: 'x', password: '1' })).status, 400);
  account(); await auth({ action: 'logout' });
  assert.equal((await auth({ action: 'register', username: 'other', password: 'other123' })).status, 409);
});

test('Android 改密校验旧密码并真正更新后续登录凭据', async () => {
  account();
  assert.equal((await auth({ action: 'changePassword', oldPassword: 'wrong', newPassword: 'after123' })).status, 400);
  assert.equal((await auth({ action: 'changePassword', oldPassword: 'before123', newPassword: 'after123' })).success, true);
  await auth({ action: 'logout' });
  assert.equal((await auth({ action: 'login', username: 'audit', password: 'before123' })).status, 401);
  assert.equal((await auth({ action: 'login', username: 'audit', password: 'after123' })).success, true);
});

test('Android 注销拒绝错误密码，正确密码才清除账号和个人库', async () => {
  account(); appLocalStore.toggleFavorite(track(1)); appLocalStore.createPlaylist('个人歌单'); appLocalStore.recordPlay(track(2));
  storage.set('music-holo-app-avatar', 'avatar'); storage.set('music-holo-session-v1', '{}');
  storage.set('music-holo-settings-v1', JSON.stringify({ colorScheme: 'dark', nickname: '保留昵称' }));
  assert.equal((await auth({ action: 'deleteAccount', password: 'wrong' })).status, 400);
  assert.equal(appLocalStore.favorites().length, 1);
  assert.equal((await auth({ action: 'deleteAccount', password: 'before123' })).success, true);
  assert.equal(readLocalAuth().user, null);
  assert.equal(appLocalStore.favorites().length, 0); assert.equal(appLocalStore.playlists().length, 0); assert.equal(appLocalStore.history().length, 0);
  assert.equal(storage.has('music-holo-app-avatar'), false); assert.equal(storage.has('music-holo-session-v1'), false);
  assert.equal(JSON.parse(storage.get('music-holo-settings-v1')).colorScheme, 'dark');
  assert.notEqual(JSON.parse(storage.get('music-holo-settings-v1')).nickname, '保留昵称');
});

test('Android 排行与公共歌单收藏完全走本机服务，刷新后仍可读取', async () => {
  appLocalStore.recordPlay(track(1)); appLocalStore.recordPlay(track(1)); appLocalStore.recordPlay(track(2));
  const ranking = await libraryService.historyTop();
  assert.equal(ranking.ok, true); assert.equal(ranking.data.rows[0].playCount, 2);
  const item = { platform: 'netease', sourceId: '123456', name: '公共歌单' };
  assert.equal((await libraryService.toggleFavoritePlaylist(item)).data?.favorited, true);
  assert.equal((await libraryService.favoritePlaylists()).data[0]?.sourceId, item.sourceId);
  assert.equal((await libraryService.toggleFavoritePlaylist(item)).data?.favorited, false);
  assert.equal((await libraryService.favoritePlaylists()).data.length, 0);
  assert.deepEqual(apiRequests, []);
});

test('Android 最近播放分页与周月窗口使用真实播放时间', async () => {
  for (let i = 1; i <= 5; i++) appLocalStore.recordPlay(track(i));
  const page = await libraryService.history(2, 2, 'week');
  assert.equal(page.data.page, 2); assert.equal(page.data.rows.length, 2); assert.equal(page.data.totalPages, 3);
  const now = Date.now();
  storage.set('music-holo-app-history', JSON.stringify([
    { ...track(1), playCount: 1, playedAt: now - 9 * 86400000 },
    { ...track(2), playCount: 2, playedAt: now - 2 * 86400000 },
    { ...track(3), playCount: 3, playedAt: now - 35 * 86400000 },
  ]));
  assert.equal((await libraryService.history(1, 20, 'week')).data.total, 1);
  assert.equal((await libraryService.history(1, 20, 'month')).data.total, 2);
});

test('Android 歌单导入将曲目保存到个人库，返回可打开的本机歌单 ID', async () => {
  const result = await playlistImportService.import('123456');
  assert.equal(result.ok, true);
  const playlist = appLocalStore.playlist(result.data.playlistId);
  assert.equal(playlist?.name, '导入验证歌单'); assert.equal(playlist?.tracks.length, 2);
});

test('备份覆盖恢复同时还原播放历史，合并恢复不重复累加计数', () => {
  appLocalStore.toggleFavorite(track(1)); appLocalStore.recordPlay(track(2));
  const backup = appLocalStore.exportBackup(); storage.clear();
  assert.equal(appLocalStore.importBackup(backup, 'overwrite').success, true);
  assert.equal(appLocalStore.history().length, 1);
  appLocalStore.importBackup(backup, 'merge');
  assert.equal(appLocalStore.history().length, 1); assert.equal(appLocalStore.history()[0].playCount, 1);
});

test('存储写入失败不得伪装为收藏、建歌单或恢复成功', async () => {
  const original = { version: 1, favorites: [track(1)], history: [], playlists: [] };
  appLocalStore.importBackup(original, 'overwrite'); rejectWrites = true;
  assert.equal(appLocalStore.importBackup({ ...original, favorites: [track(2)] }, 'overwrite').success, false);
  const result = await libraryService.toggleFavorite(track(3));
  assert.equal(result.ok, false); assert.equal(appLocalStore.favorites()[0].id, '1');
});
