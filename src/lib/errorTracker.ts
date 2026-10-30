/**
 * 全局错误采集内核（错误隔离第 1 层的"记账"部分）
 * ==================================================================
 * 为什么单独抽成纯模块：
 *  1. 采集逻辑（去重、限流、分类）是**全站稳定性的账本**，必须可单测；
 *  2. 不在模块顶层触碰 window，测试环境（node --strip-types）可直接 import。
 *
 * 设计要点：
 *  - **有界环形缓冲**：崩溃风暴时不能把自己吃成内存泄漏，上限 MAX_ENTRIES；
 *  - **同源去重**：同一个错误在 React 重试 / 重复渲染里会被抛很多次，
 *    只记一次并累加 count，否则 50 条缓冲会被一个错误占满，真正的第二个问题看不见；
 *  - **分类**：timeout / network / auth / render / chunk / other ——
 *    对齐上线诊断要求的"区分超时 / 网络 / 鉴权三类提示"；
 *  - **预留上报口**：`registerReporter()` 就是 Sentry/自建埋点的接入点，
 *    见 `window.__ERROR_TRACKER__`（由 ErrorTrackerBootstrap 挂载）。
 */
import { classifyTransportError, type ErrorClass } from "./errorClassify.ts";

export interface TrackedError {
  /** 递增序号，便于外部增量拉取 */
  seq: number;
  /** 首次发生时间戳 */
  at: number;
  /** 同类错误的重复次数 */
  count: number;
  /** 归类（超时 / 网络 / 鉴权 / 渲染 / 分片加载 / 其他） */
  kind: ErrorClass;
  /** 精简信息（截断后），不含堆栈全文 */
  message: string;
  /** 来源标记：window / promise / boundary:xxx / manual */
  source: string;
}

export const MAX_ENTRIES = 50;
/** 单条 message 上限：堆栈全文不进账本（隐私 + 体积） */
const MESSAGE_MAX = 240;

export interface TrackerCore {
  /** 记一笔；返回该条账本（重复错误返回已有条目） */
  push(input: { message: unknown; source?: string; kind?: ErrorClass }): TrackedError;
  /** 快照（按 seq 升序），after 用于增量读取 */
  snapshot(after?: number): TrackedError[];
  /** 当前计数（供 UI 显示"已静默记录 N 个异常"） */
  size(): number;
  /** 接入上报通道（Sentry / 自建埋点）；返回取消注册函数 */
  registerReporter(fn: (entry: TrackedError) => void): () => void;
  clear(): void;
}

const shorten = (s: string): string => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > MESSAGE_MAX ? `${flat.slice(0, MESSAGE_MAX - 1)}…` : flat;
};

/** 从任意被抛出的值里取可读信息 */
export const messageOf = (input: unknown): string => {
  if (input instanceof Error) return input.message || input.name;
  if (typeof input === "string") return input;
  try {
    return JSON.stringify(input) ?? String(input);
  } catch {
    return String(input);
  }
};

export function createTracker(): TrackerCore {
  const entries: TrackedError[] = [];
  const reporters = new Set<(e: TrackedError) => void>();
  /** 去重键 → 条目引用 */
  const index = new Map<string, TrackedError>();
  let seq = 0;

  const emit = (entry: TrackedError) => {
    for (const fn of reporters) {
      try {
        fn(entry);
      } catch {
        /* 上报通道自身异常绝不能再冒泡（否则"记错误"成了新的错误源） */
      }
    }
  };

  return {
    push({ message, source = "manual", kind }) {
      const text = shorten(messageOf(message));
      const cls: ErrorClass = kind ?? classifyTransportError(message);
      const key = `${cls}|${source}|${text}`;
      const hit = index.get(key);
      if (hit) {
        hit.count += 1;
        return hit;
      }
      const entry: TrackedError = {
        seq: ++seq,
        at: Date.now(),
        count: 1,
        kind: cls,
        message: text,
        source,
      };
      entries.push(entry);
      index.set(key, entry);
      // 有界：丢最旧的一条，同时撤掉它的去重索引（允许它隔一段时间后重新入账）
      while (entries.length > MAX_ENTRIES) {
        const oldest = entries.shift();
        if (oldest) {
          const oldestKey = `${oldest.kind}|${oldest.source}|${oldest.message}`;
          if (index.get(oldestKey) === oldest) index.delete(oldestKey);
        }
      }
      emit(entry);
      return entry;
    },
    snapshot(after = 0) {
      return entries.filter((e) => e.seq > after).map((e) => ({ ...e }));
    },
    size() {
      return entries.length;
    },
    registerReporter(fn) {
      reporters.add(fn);
      return () => reporters.delete(fn);
    },
    clear() {
      entries.length = 0;
      index.clear();
    },
  };
}

/** 全站唯一实例（模块级单例：多组件共享同一本账） */
export const errorTracker = createTracker();
