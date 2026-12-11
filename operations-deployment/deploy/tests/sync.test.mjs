/**
 * 云同步客户端（P0 第 3 步）· 单测
 * ------------------------------------------------------------------
 * 覆盖：字段级偏好合并、背景图按 id 合并、退避封顶、
 * 同步四态状态机（离线入队 / 推送成功 / 失败重试 / 拉取收敛 / 未登录停用）。
 *
 * 运行：node --experimental-strip-types --no-warnings operations-deployment/deploy/tests/sync.test.mjs
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SyncManager,
  emptyQueue,
  mergeBgImages,
  mergeSettingsPatch,
  nextRetryDelayMs,
  SYNC_QUEUE_KEY,
} from "../../../src/lib/sync.ts";

/* ---------- 存储替身 ---------- */
function fakeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

/* ---------- fetch 替身：按 URL + action 路由 ---------- */
function fakeFetch(handlers) {
  const calls = [];
  const fn = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    calls.push({ url, action: body.action, body });
    const handler = handlers[body.action] ?? handlers[`${url}:${body.action}`];
    const result = handler
      ? handler(body, calls.length)
      : { status: 200, json: { success: true } };
    return { status: result.status ?? 200, json: result.json };
  };
  fn.calls = calls;
  return fn;
}

/* ---------- 定时器替身 ---------- */
function fakeTimers() {
  const pending = [];
  return {
    setTimer: (fn, ms) => {
      pending.push({ fn, ms });
      return pending.length - 1;
    },
    clearTimer: (h) => {
      if (h != null) pending[h] = null;
    },
    _pending: pending,
    _runNext: () => {
      const next = pending.find((p) => p);
      if (next) next.fn();
      return next ?? null;
    },
  };
}

/* ============================ 纯函数 ============================ */

test("偏好合并：字段级 last-write-wins，服务端独有字段保留", () => {
  const merged = mergeSettingsPatch({ a: 1, b: 2, c: 3 }, { b: 20, d: 4 });
  assert.deepEqual(merged, { a: 1, b: 20, c: 3, d: 4 });
});

test("背景图合并：同 id 本地优先，服务端独有保留，本地新增追加并保持排序", () => {
  const server = [
    { id: 1, name: "A", dataUrl: "a", sortOrder: 0 },
    { id: 2, name: "B", dataUrl: "b", sortOrder: 1 },
  ];
  const local = [
    { id: 1, name: "A2", dataUrl: "a2", sortOrder: 0 },
    { name: "C", dataUrl: "c", sortOrder: 2 },
  ];
  const merged = mergeBgImages(server, local);
  assert.equal(merged.length, 3);
  assert.deepEqual(merged[0], { id: 1, name: "A2", dataUrl: "a2", sortOrder: 0 });
  assert.deepEqual(merged[1], { id: 2, name: "B", dataUrl: "b", sortOrder: 1 });
  assert.equal(merged[2].name, "C");
});

test("退避：指数增长且封顶 30s", () => {
  assert.equal(nextRetryDelayMs(0), 1_000);
  assert.equal(nextRetryDelayMs(1), 2_000);
  assert.equal(nextRetryDelayMs(2), 4_000);
  assert.equal(nextRetryDelayMs(10), 30_000);
  assert.equal(nextRetryDelayMs(50), 30_000);
});

test("空队列结构稳定", () => {
  assert.deepEqual(emptyQueue(), { settingsPatch: null, bgImages: null, playRecords: [] });
});

/* ============================ 状态机 ============================ */

test("离线：设置改动入队，状态置 offline，不发请求", async () => {
  const storage = fakeStorage();
  const fetchJson = fakeFetch({});
  const timers = fakeTimers();
  const manager = new SyncManager({ storage, fetchJson, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  manager.setOnline(false);
  manager.markSettingsDirty({ volume: 0.5 });
  await manager.flush("settings");

  assert.equal(manager.getStates().settings, "offline");
  assert.equal(fetchJson.calls.length, 0, "离线期间不得发请求");
  const queue = JSON.parse(storage.getItem(SYNC_QUEUE_KEY));
  assert.deepEqual(queue.settingsPatch, { volume: 0.5 });
});

test("在线：偏好推送成功 → synced，队列清空", async () => {
  const storage = fakeStorage();
  const fetchJson = fakeFetch({
    pushSettings: () => ({ status: 200, json: { success: true } }),
  });
  const timers = fakeTimers();
  const manager = new SyncManager({ storage, fetchJson, setTimer: timers.setTimer, clearTimer: timers.clearTimer });

  manager.markSettingsDirty({ volume: 0.7 });
  await manager.flush("settings");

  assert.equal(manager.getStates().settings, "synced");
  const queue = JSON.parse(storage.getItem(SYNC_QUEUE_KEY));
  assert.equal(queue.settingsPatch, null);
  assert.equal(fetchJson.calls[0].action, "pushSettings");
  assert.deepEqual(fetchJson.calls[0].body.settings, { volume: 0.7 });
});

test("失败：状态置 failed 并安排退避重试，重试成功后回到 synced", async () => {
  const storage = fakeStorage();
  let fail = true;
  const fetchJson = fakeFetch({
    pushSettings: () => (fail ? { status: 500, json: { success: false } } : { status: 200, json: { success: true } }),
  });
  const timers = fakeTimers();
  const manager = new SyncManager({ storage, fetchJson, setTimer: timers.setTimer, clearTimer: timers.clearTimer });

  manager.markSettingsDirty({ volume: 0.9 });
  await manager.flush("settings");
  assert.equal(manager.getStates().settings, "failed");
  assert.ok(timers._pending.some((p) => p), "应安排重试定时器");

  fail = false;
  timers._runNext(); // 触发退避重试
  await manager.flush("settings");
  assert.equal(manager.getStates().settings, "synced");
});

test("拉取收敛：服务端副本与本地增量合并后落地本地，再推送增量", async () => {
  const storage = fakeStorage();
  const applied = [];
  const fetchJson = fakeFetch({
    pushSettings: () => ({ status: 200, json: { success: true } }),
    "": () => ({
      status: 200,
      json: { success: true, data: { settings: { x: 1, y: 2 }, bgImages: [] } },
    }),
  });
  // GET /api/sync 无 action：用默认 handler
  const getHandler = () => ({
    status: 200,
    json: { success: true, data: { settings: { x: 1, y: 2 }, bgImages: [] } },
  });
  const calls = [];
  const wrapped = async (url, init) => {
    calls.push({ url, init });
    if (init?.method === "POST") return fetchJson(url, init);
    return { status: 200, json: getHandler().json };
  };
  const timers = fakeTimers();
  const manager = new SyncManager({
    storage,
    fetchJson: wrapped,
    applyLocalSettings: (s) => applied.push(s),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  // 预置本地未推送增量
  manager.markSettingsDirty({ y: 3 });
  await manager.flush("settings"); // 先清掉本地增量（模拟已推送状态不可用：改为直接构造队列）
  const queue = JSON.parse(storage.getItem(SYNC_QUEUE_KEY));
  queue.settingsPatch = { y: 3 };
  storage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));

  await manager.pull();

  assert.deepEqual(applied[0], { x: 1, y: 3 }, "服务端字段与本地增量按字段合并");
  const postCall = calls.find((c) => c.init?.method === "POST");
  assert.deepEqual(JSON.parse(postCall.init.body).settings, { y: 3 }, "仅推送本地增量");
  assert.equal(manager.getStates().settings, "synced");
});

test("未登录（401）：同步停用，状态保持 synced，不写本地", async () => {
  const storage = fakeStorage();
  const applied = [];
  const wrapped = async (url, init) => {
    if (init?.method === "POST") return { status: 401, json: { success: false, code: "AUTH_REQUIRED" } };
    return { status: 401, json: { success: false, code: "AUTH_REQUIRED" } };
  };
  const timers = fakeTimers();
  const manager = new SyncManager({
    storage,
    fetchJson: wrapped,
    applyLocalSettings: (s) => applied.push(s),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  await manager.pull();
  assert.equal(manager.getStates().settings, "synced");
  assert.equal(applied.length, 0);
});

test("播放记录：离线入队，联网补录成功后清空", async () => {
  const storage = fakeStorage();
  const fetchJson = fakeFetch({
    pushPlayRecords: () => ({ status: 200, json: { success: true, count: 1 } }),
  });
  const timers = fakeTimers();
  const manager = new SyncManager({ storage, fetchJson, setTimer: timers.setTimer, clearTimer: timers.clearTimer });

  manager.setOnline(false);
  manager.enqueuePlayRecord("netease", { id: "t1", name: "歌" });
  await manager.flush("playRecords");
  assert.equal(manager.getStates().playRecords, "offline");

  manager.setOnline(true);
  await manager.flush("playRecords");
  assert.equal(manager.getStates().playRecords, "synced");
  const queue = JSON.parse(storage.getItem(SYNC_QUEUE_KEY));
  assert.equal(queue.playRecords.length, 0);
  const call = fetchJson.calls.find((c) => c.action === "pushPlayRecords");
  assert.equal(call.body.records[0].trackData.id, "t1");
});

test("播放记录队列上限 200，防极端离线膨胀", async () => {
  const storage = fakeStorage();
  const timers = fakeTimers();
  const manager = new SyncManager({
    storage,
    fetchJson: fakeFetch({}),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  manager.setOnline(false);
  for (let i = 0; i < 250; i++) manager.enqueuePlayRecord("netease", { id: `t${i}` });
  const queue = JSON.parse(storage.getItem(SYNC_QUEUE_KEY));
  assert.equal(queue.playRecords.length, 200);
  assert.equal(queue.playRecords[0].trackData.id, "t50", "应丢弃最旧的 50 条");
});
