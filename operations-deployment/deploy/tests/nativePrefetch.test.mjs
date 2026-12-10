import assert from 'node:assert/strict';
import { test } from 'node:test';
import { register } from 'node:module';
register(new URL('./aliasHooks.mjs', import.meta.url));
const { runNativePrefetch } = await import('../../../src/lib/nativePrefetch.ts');

const track = (id) => ({ id: String(id), platformId: 'netease', name: `track-${id}`, artists: [], duration: 180, picUrl: '' });
const key = (raw) => `${raw.platformId}:${raw.id}`;
function fixture(overrides = {}) {
  const f = {
    state: { queue: [track(1), track(2), track(3)], currentKey: 'netease:1', mode: 'order', autoContinue: true, depth: 10,
      quality: '320k', strategy: 'auto', sourceId: null, publicFallback: true, ...overrides },
    commits: [], requests: [], reports: [], similarRequests: [], cancelled: false,
  };
  f.ports = {
    current: () => f.state,
    cancelled: () => f.cancelled,
    resolve: async (raw) => { f.requests.push(raw.id); return { key: key(raw), url: `https://audio.test/${raw.id}` }; },
    similar: async (raw, limit) => { f.similarRequests.push({ id: raw.id, limit }); return Array.from({ length: 30 }, (_, n) => track(n + 1)); },
    commit: async (items, additions) => { f.commits.push({ items, additions }); f.state = { ...f.state, queue: [...f.state.queue, ...additions] }; },
    report: (event) => f.reports.push(event),
  };
  f.run = (options) => runNativePrefetch(f.state, f.ports, options);
  return f;
}
function gate() { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; }

test('short queue is filled before the last track and never exceeds the background target', async () => {
  const f = fixture();
  assert.equal(await f.run(), 'applied');
  assert.deepEqual(f.commits[0].items.map((item) => item.key), Array.from({ length: 10 }, (_, n) => `netease:${n + 2}`));
  assert.equal(f.commits[0].additions.length, 8);
  assert.equal(f.state.queue.length, 11);
  assert.equal(f.similarRequests.length, 1);
  assert.ok(f.similarRequests[0].limit <= 20);
});

test('single-track foreground queue can prefetch four unique recommendations', async () => {
  const f = fixture({ queue: [track(1)], depth: 4 });
  await f.run();
  assert.deepEqual(f.commits[0].items.map((item) => item.key), ['netease:2', 'netease:3', 'netease:4', 'netease:5']);
});

test('enough existing tracks require no recommendation request', async () => {
  const f = fixture({ queue: Array.from({ length: 12 }, (_, n) => track(n + 1)) });
  await f.run();
  assert.equal(f.similarRequests.length, 0);
  assert.equal(f.commits[0].items.length, 10);
});

test('disabled automatic continuation preserves ordered loop behavior without fetching recommendations', async () => {
  const f = fixture({ currentKey: 'netease:3', autoContinue: false });
  await f.run();
  assert.equal(f.similarRequests.length, 0);
  assert.deepEqual(f.commits[0].items.map((item) => item.key), ['netease:1', 'netease:2']);
});

test('single repeat needs no next-items bridge call', async () => {
  const f = fixture({ mode: 'single' });
  assert.equal(await f.run(), 'skipped');
  assert.equal(f.commits.length, 0);
  assert.equal(f.requests.length, 0);
});

for (const [label, mutate] of [
  ['queue addition', (state) => ({ ...state, queue: [...state.queue, track(99)] })],
  ['queue removal', (state) => ({ ...state, queue: state.queue.slice(0, 1) })],
  ['queue clear', (state) => ({ ...state, queue: [] })],
  ['track change', (state) => ({ ...state, currentKey: 'netease:2' })],
  ['mode change', (state) => ({ ...state, mode: 'single' })],
  ['auto-continue change', (state) => ({ ...state, autoContinue: false })],
  ['source change', (state) => ({ ...state, sourceId: 123 })],
  ['quality change', (state) => ({ ...state, quality: 'flac' })],
]) {
  test(`late resolver response after ${label} cannot mutate either queue`, async () => {
    const f = fixture();
    const pending = gate();
    f.ports.resolve = async (raw) => { await pending.promise; return { key: key(raw), url: 'https://audio.test/current' }; };
    const running = f.run();
    f.state = mutate(f.state);
    const latest = f.state;
    pending.resolve();
    assert.equal(await running, 'stale');
    assert.equal(f.commits.length, 0);
    assert.equal(f.state, latest);
  });
}

test('superseded identical requests cannot commit twice', async () => {
  const f = fixture();
  const pending = gate();
  f.ports.resolve = async (raw) => { await pending.promise; return { key: key(raw), url: 'https://audio.test/current' }; };
  const running = f.run();
  f.cancelled = true;
  pending.resolve();
  assert.equal(await running, 'stale');
  assert.equal(f.commits.length, 0);
});

test('empty recommendations keep already resolved existing tracks', async () => {
  const f = fixture();
  f.ports.similar = async () => [];
  await f.run();
  assert.equal(f.commits[0].items.length, 2);
  assert.equal(f.commits[0].additions.length, 0);
});

test('all resolution failures preserve existing native buffer instead of clearing it', async () => {
  const f = fixture();
  f.ports.resolve = async () => null;
  assert.equal(await f.run(), 'empty');
  assert.equal(f.commits.length, 0);
});

test('failed recommendations do not discard successfully resolved existing tracks', async () => {
  const f = fixture();
  f.ports.similar = async () => { throw new Error('upstream unavailable'); };
  assert.equal(await f.run(), 'applied');
  assert.equal(f.commits[0].items.length, 2);
});

test('hung resolution has a time limit and cannot clear native buffer', async () => {
  const f = fixture();
  f.ports.resolve = () => new Promise(() => {});
  f.ports.similar = async () => [];
  assert.equal(await f.run({ timeoutMs: 25, requestTimeoutMs: 10 }), 'empty');
  assert.equal(f.commits.length, 0);
  assert.ok(f.reports.some((event) => event.reason === 'resolve-timeout'));
});

test('bridge rejection is reported without an unhandled promise or a false success', async () => {
  const f = fixture();
  f.ports.commit = async () => { throw new Error('native rejected stale key'); };
  assert.equal(await f.run(), 'bridge-failed');
  assert.ok(f.reports.some((event) => event.reason === 'bridge-failed'));
});
