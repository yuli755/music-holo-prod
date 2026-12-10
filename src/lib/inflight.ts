/**
 * 并发请求合并（in-flight dedupe）
 * ------------------------------------------------------------------
 * 同一 key 的并发调用共享一个 Promise，各自拿到同一结果。
 *
 * 为什么需要：搜索连点「重试」、切平台后立刻切回、发现页与搜索页
 * 同时请求同一榜单时，会出现同一上游被并发打多次 —— 既浪费配额，
 * 也更容易触发限流，反而让「取不到资料」更频繁。
 *
 * 纯函数模块（仅依赖 Promise），可直接 Node 测试。
 */

export interface InflightHandle<T = unknown> {
  run: <T>(key: string, task: () => Promise<T>) => Promise<T>;
  /** 当前进行中的 key 数（诊断/测试用） */
  size: () => number;
  /** 清空（测试/热重载用；不会取消在途请求） */
  clear: () => void;
}

export function createInflight(): InflightHandle {
  const map = new Map<string, Promise<unknown>>();

  const run = <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const existing = map.get(key);
    if (existing) return existing as Promise<T>;
    const pending = task().finally(() => {
      // 只清理自己：若期间有人 clear 后重新注册，不能误删新 Promise
      if (map.get(key) === pending) map.delete(key);
    });
    map.set(key, pending);
    return pending;
  };

  return {
    run,
    size: () => map.size,
    clear: () => map.clear(),
  };
}

/** 进程级共享实例（服务层使用） */
export const sharedInflight = createInflight();
