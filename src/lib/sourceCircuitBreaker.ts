export type CircuitStatus = "closed" | "open" | "half-open";

export interface CircuitSnapshot {
  id: string;
  status: CircuitStatus;
  failures: number;
  cooldownUntil: number;
  lastFailureAt?: number;
  lastSuccessAt?: number;
}

export const CircuitState = {
  initial(id: string): CircuitSnapshot {
    return { id, status: "closed", failures: 0, cooldownUntil: 0 };
  },
};

const FAILURE_THRESHOLD = 2;
const BASE_COOLDOWN_MS = 60_000;
const MAX_COOLDOWN_MS = 10 * 60_000;

export function shouldAttempt(state: CircuitSnapshot, now = Date.now()): boolean {
  if (state.status === "closed") return true;
  if (state.status === "half-open") return false;
  return state.cooldownUntil <= now;
}

export function recordFailure(state: CircuitSnapshot, now = Date.now()): CircuitSnapshot {
  const failures = state.failures + 1;
  const cooldown = Math.min(MAX_COOLDOWN_MS, BASE_COOLDOWN_MS * 2 ** Math.max(0, failures - FAILURE_THRESHOLD));
  return {
    ...state,
    failures,
    status: failures >= FAILURE_THRESHOLD ? "open" : "closed",
    cooldownUntil: failures >= FAILURE_THRESHOLD ? now + cooldown : 0,
    lastFailureAt: now,
  };
}

export function recordSuccess(state: CircuitSnapshot, now = Date.now()): CircuitSnapshot {
  return { ...state, status: "closed", failures: 0, cooldownUntil: 0, lastSuccessAt: now };
}

export function stateSnapshot(state: CircuitSnapshot, now = Date.now()) {
  if (state.status === "open" && state.cooldownUntil <= now) return { ...state, status: "half-open" as const, cooldown: false };
  return { ...state, cooldown: state.status === "open" && state.cooldownUntil > now };
}
