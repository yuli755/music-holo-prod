"use client";

import { useCallback, useEffect, useRef } from "react";
import { DOUBLE_TAP_MS, classifyTap } from "@/lib/stageLayers";

/**
 * 歌词舞台的单击 / 双击分离
 * ------------------------------------------------------------------
 * 产品语义（用户明确要求）：
 *   单击空白处 → 切换到歌词层（看词）
 *   双击       → 播放 / 暂停
 *
 * 难点在于浏览器会把双击的第一下也派发成 click。若单击动作立即执行，
 * 用户想暂停时视图会先跳一次，体验是错的。
 *
 * 做法：单击先延迟 DOUBLE_TAP_MS 再执行；若窗口内来了第二下，
 * 取消那个待执行的单击，改走双击动作。代价是单击有 250ms 延迟，
 * 换来双击不误触 —— 这是移动端的标准取舍。
 */
export function useTapLayer(onSingle: () => void, onDouble: () => void) {
  const lastTapRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 回调放进 ref，避免调用方每次渲染都生成新 handler。
  // 在 effect 里同步而不是渲染期赋值：React 不允许渲染期间写 ref
  // （并发模式下被丢弃的渲染会污染 ref）。effect 在提交后运行，
  // 用户事件必然晚于它，语义与原来一致。
  const singleRef = useRef(onSingle);
  const doubleRef = useRef(onDouble);
  useEffect(() => {
    singleRef.current = onSingle;
    doubleRef.current = onDouble;
  });

  // 组件卸载时清掉待执行的单击，防止在已卸载的树上触发状态更新
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const onClick = useCallback((e?: { stopPropagation?: () => void }) => {
    e?.stopPropagation?.();
    const now = Date.now();
    const intent = classifyTap(now, lastTapRef.current);

    if (intent === "double") {
      // 撤销上一次还没执行的单击，否则会先跳视图再暂停
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      lastTapRef.current = null;
      doubleRef.current();
      return;
    }

    lastTapRef.current = now;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      lastTapRef.current = null;
      singleRef.current();
    }, DOUBLE_TAP_MS);
  }, []);

  return { onClick };
}
