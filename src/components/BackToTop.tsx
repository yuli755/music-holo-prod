"use client";

import React, { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";

/** 返回顶部浮动按钮：滚动超过 600px 后出现，位于播放器上方右侧 */
export default function BackToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setVisible(window.scrollY > 600));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <button
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="返回顶部"
      title="返回顶部"
      className={`fixed bottom-24 right-4 z-30 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--holo-border)] bg-[var(--holo-surface)]/90 text-[var(--holo-text-muted)] shadow-[0_8px_24px_rgba(31,35,66,.18)] backdrop-blur transition-all duration-300 hover:-translate-y-0.5 hover:text-[var(--holo-red)] sm:right-6 ${
        visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"
      }`}
    >
      <ArrowUp className="h-4 w-4" />
    </button>
  );
}
