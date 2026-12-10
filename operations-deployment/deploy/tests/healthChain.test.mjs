import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('解析路由为每个 source attempt 写入健康事件并带关联字段', () => {
  const source = readFileSync(new URL('../../../src/app/api/sources/resolve/route.ts', import.meta.url), 'utf8');
  assert.match(source, /recordHealthEvent/);
  assert.match(source, /scope:\s*["']resolve["']/);
  assert.match(source, /sourceId|sourceName/);
  assert.match(source, /quality/);
});

test('播放器媒体失败上报健康事件且不阻塞播放', () => {
  const source = readFileSync(new URL('../../../src/hooks/usePlayer.ts', import.meta.url), 'utf8');
  assert.match(source, /api\/health\/events/);
  assert.match(source, /MediaError|MEDIA_ERR|audio.*error|onerror/i);
  assert.match(source, /catch\(\(\) => \{\}\)/);
});

test('健康摘要包含熔断状态和播放失败范围', () => {
  const source = readFileSync(new URL('../../../src/lib/healthEvents.ts', import.meta.url), 'utf8');
  assert.match(source, /circuit|cooldown|half-open|playback/);
});
