import assert from 'node:assert/strict';
import { test } from 'node:test';
import { register } from 'node:module';
register(new URL('./aliasHooks.mjs', import.meta.url));
const { CircuitState, shouldAttempt, recordFailure, recordSuccess, stateSnapshot } = await import('../../../src/lib/sourceCircuitBreaker.ts');

test('连续失败打开熔断并进入冷却', () => {
  let state = CircuitState.initial('source:2');
  state = recordFailure(state, 1000);
  assert.equal(shouldAttempt(state, 1001), true);
  state = recordFailure(state, 2000);
  assert.equal(state.status, 'open');
  assert.equal(shouldAttempt(state, 2001), false);
  assert.equal(stateSnapshot(state, 2001).cooldown, true);
});

test('冷却到期进入半开，只允许一次探测', () => {
  let state = CircuitState.initial('source:2');
  state = recordFailure(recordFailure(state, 0), 1);
  const at = state.cooldownUntil + 1;
  assert.equal(shouldAttempt(state, at), true);
  assert.equal(shouldAttempt({ ...state, status: 'half-open' }, at), false);
});

test('半开探测成功恢复，失败重新打开', () => {
  let state = CircuitState.initial('source:2');
  state = recordFailure(recordFailure(state, 0), 1);
  state = { ...state, status: 'half-open' };
  assert.equal(recordSuccess(state, 100).status, 'closed');
  assert.equal(recordFailure(state, 100).status, 'open');
});
