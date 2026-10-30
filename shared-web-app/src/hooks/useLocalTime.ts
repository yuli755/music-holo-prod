"use client";

/**
 * 水合安全的「本地时间」读取 —— Music Holo
 * ==================================================================
 * 为什么必须有这个文件（React 错误 #418 的根治）：
 *   SSR 进程的时区 ≠ 浏览器时区。开发机两者同为 +08 所以永远测不出来；
 *   生产容器是 UTC、浏览器是 +08，凡是「render 期直接 new Date() 再
 *   渲染成文字」的地方（时段问候、每日博客日期、按日轮换的种子），
 *   同一组件 SSR 与 hydration 首帧就会渲染出**不同的文本** →
 *   React 水合失败整树降级重渲。
 *
 * 修法用 React 官方的 useSyncExternalStore 三件套：
 *   getServerSnapshot 给固定值 → SSR HTML 与 hydration 首帧必然一致；
 *   水合完成后 React 自动重读 getSnapshot → 客户端显示真实本地时间。
 *   代价只是挂载后的一帧刷新，换来的是永不 #418。
 *
 * 注意：getSnapshot 必须返回**缓存的**对象（React 19 用 Object.is 判等，
 * 每次新建对象会触发 "getSnapshot should be cached" 无限重渲），
 * 所以下面的日粒度快照带 key 缓存。
 */

import { useSyncExternalStore } from "react";

/** 每分钟 tick 一次：跨小时/跨午夜时组件自动刷新（日轮换语义正好需要） */
function subscribe(onChange: () => void): () => void {
  const t = setInterval(onChange, 60_000);
  return () => clearInterval(t);
}

/** 本地小时（0~23）。SSR/水合首帧固定 12，挂载后为浏览器真实值 */
export function useLocalHour(): number {
  return useSyncExternalStore(
    subscribe,
    () => new Date().getHours(),
    () => 12
  );
}

/** 日粒度快照：轮换种子 + 中文短日期（"10月22日"） */
export type LocalDay = { seed: number; label: string };

/** 服务端固定快照：种子 0 不轮换、日期占位「今日」，SSR 与首帧恒一致 */
const SERVER_DAY: LocalDay = { seed: 0, label: "今日" };

let dayCache: { key: string; value: LocalDay } | null = null;
function getLocalDaySnapshot(): LocalDay {
  const now = new Date();
  const key = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  if (!dayCache || dayCache.key !== key) {
    dayCache = {
      key,
      value: {
        seed: now.getFullYear() * 372 + (now.getMonth() + 1) * 31 + now.getDate(),
        label: now.toLocaleDateString("zh-CN", { month: "long", day: "numeric" }),
      },
    };
  }
  return dayCache.value;
}

/** 本地「今天」：按日轮换种子 + 显示日期。SSR 首帧用固定值，挂载后校正 */
export function useLocalDay(): LocalDay {
  return useSyncExternalStore(subscribe, getLocalDaySnapshot, () => SERVER_DAY);
}
