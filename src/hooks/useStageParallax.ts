"use client";

import { useEffect, useRef } from "react";

/**
 * 舞台视差（3D 纵深感）
 * ------------------------------------------------------------------
 * 目的：让歌词页不是"一张平面图 + 一段字"，而是分层的空间——
 *   · 背景场景（星轨/星云）跟着指针反向轻移，像在远处；
 *   · 唱片朝指针方向做 ±6° 的 3D 倾斜（父级给 perspective）；
 *   · 近景光点朝同方向大幅移动，产生"镜头在动"的视差；
 *   · 歌词层逆着场景轻微反向移动，夹在两者中间。
 *
 * 实现：一个 rAF 循环把归一化指针位（-1..1）插值后写到 CSS 变量
 * --px / --py 上，各层在 CSS 里按自己的倍率消费，组件不重复计算。
 * 静止后自动停掉 rAF（不空转），指针一动再唤醒。
 *
 * 边界：
 *   · 系统开了 reduced-motion → 整体不启用（返回的 ref 仍然可用）；
 *   · iOS 需要用户授权才发 deviceorientation，未授权时只有指针视差。
 */
export function useStageParallax(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    let tx = 0;
    let ty = 0;
    let cx = 0;
    let cy = 0;
    let raf = 0;

    const apply = () => {
      el.style.setProperty("--px", cx.toFixed(4));
      el.style.setProperty("--py", cy.toFixed(4));
    };

    const tick = () => {
      cx += (tx - cx) * 0.09;
      cy += (ty - cy) * 0.09;
      // 收敛后吸入目标值并停帧：静止时零开销
      if (Math.abs(tx - cx) < 0.002 && Math.abs(ty - cy) < 0.002) {
        cx = tx;
        cy = ty;
        apply();
        raf = 0;
        return;
      }
      apply();
      raf = requestAnimationFrame(tick);
    };

    const kick = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };

    const onPointer = (e: PointerEvent) => {
      tx = (e.clientX / window.innerWidth - 0.5) * 2;
      ty = (e.clientY / window.innerHeight - 0.5) * 2;
      kick();
    };

    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      // gamma: 左右倾 ±90，beta: 前后倾；取 ±30° 归一，避免小幅抖动就满幅
      tx = Math.max(-1, Math.min(1, e.gamma / 30));
      ty = Math.max(-1, Math.min(1, (e.beta - 45) / 30));
      kick();
    };

    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("deviceorientation", onOrient);
    apply();

    return () => {
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("deviceorientation", onOrient);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [enabled]);

  return ref;
}
