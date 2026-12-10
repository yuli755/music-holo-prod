"use client";

/**
 * 首次启动引导（对应缺口 G9）
 * ------------------------------------------------------------------
 * 三步价值主张：聚合搜索 / 沉浸歌词 / 本地音乐。
 *
 * 设计约束（与 8-misc-all.html 的原型一致）：
 *   1. **只展示一次**：看过或跳过后写入 localStorage，不再打扰；
 *   2. **不拦截浏览**：引导是全屏浮层但可跳过，绝不阻止用户先去找歌；
 *   3. **不与 PWA 安装引导连续打断**：两者通过 window 事件互斥 ——
 *      引导打开时 PwaPrompts 收起安装浮条，引导结束后 PWA 再按原节奏出现；
 *   4. **文案不夸大**：只说产品确实有的能力（聚合搜索 / 可选歌词场景 /
 *      设备音频文件），不承诺 VR 硬件，也不承诺在线曲目能离线播放。
 *
 * 与 PwaPrompts 的关系：两者都挂在根 layout，互不 import，
 * 通过 `holo-guide-open` 事件广播状态。
 */

import { useCallback, useEffect, useState } from "react";
import { ChevronRight, SkipForward, X } from "lucide-react";

const GUIDE_DONE_KEY = "music-holo-first-guide-v1";

interface GuideStep {
  title: string;
  body: string;
  /** 装饰色：红韵 / 紫 / 青，与产品令牌一致 */
  accent: string;
  glyph: string;
}

const STEPS: GuideStep[] = [
  {
    title: "四个平台的歌\n在一个播放器里",
    body: "网易云、QQ音乐、酷狗、酷我 —— 搜索一次，全部结果放在一起。不用来回切换 App。",
    accent: "#c20c0c",
    glyph: "搜",
  },
  {
    title: "沉浸式歌词\n也可切换为纯文字",
    body: "可选歌词场景、逐字点亮与双语显示；这是一种界面视觉，不要求 VR 设备。歌词始终可滚动、可定位。",
    accent: "#9872ff",
    glyph: "词",
  },
  {
    title: "设备里的音乐\n断网也能听",
    body: "授予本地音乐访问权限后，可播放已扫描到的音频文件。在线目录缓存不等于音频已下载。",
    accent: "#42d9ff",
    glyph: "本",
  },
];

function readDone(): boolean {
  try {
    return window.localStorage.getItem(GUIDE_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

function markDone() {
  try {
    window.localStorage.setItem(GUIDE_DONE_KEY, "1");
  } catch {
    /* 隐私模式下写不了：本次会话仍可正常展示，只是下次会再出现 */
  }
}

export default function FirstRunGuide() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  const close = useCallback((completed: boolean) => {
    if (completed) markDone();
    setOpen(false);
    setStep(0);
    // 通知 PWA 提示层：引导关掉了，安装浮条可以按原节奏出现
    try {
      window.dispatchEvent(new CustomEvent("holo-guide-open", { detail: { open: false } }));
    } catch {
      /* 老浏览器没有 CustomEvent 构造：忽略 */
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (readDone()) return;
    // 延后一拍：先让首页完成首屏渲染，引导再浮上来，避免与首屏动画抢帧
    const t = window.setTimeout(() => {
      setOpen(true);
      try {
        window.dispatchEvent(new CustomEvent("holo-guide-open", { detail: { open: true } }));
      } catch {
        /* 忽略 */
      }
    }, 600);
    return () => window.clearTimeout(t);
  }, []);

  if (!open) return null;
  const current = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#0b0d1a]/92 px-6"
      role="dialog"
      aria-modal="true"
      aria-label="首次使用引导"
      data-testid="first-run-guide"
    >
      <div className="w-full max-w-[380px] text-center">
        {/* 视觉 */}
        <div
          className="mx-auto mb-7 flex h-[168px] w-[168px] items-center justify-center rounded-full text-4xl font-black text-white shadow-2xl"
          style={{
            background: `radial-gradient(circle at 32% 28%, ${current.accent}cc, transparent 58%), linear-gradient(150deg, ${current.accent}aa, #12142a)`,
            boxShadow: `0 24px 70px ${current.accent}55`,
          }}
          aria-hidden="true"
        >
          {current.glyph}
        </div>

        <h2 className="whitespace-pre-line text-[21px] font-black leading-[1.35] text-white">
          {current.title}
        </h2>
        <p className="mx-auto mt-3 max-w-[320px] text-[13px] leading-[1.75] text-white/60">
          {current.body}
        </p>

        {/* 进度点 */}
        <div className="mt-6 flex items-center justify-center gap-2" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span
              key={s.title}
              className="h-1.5 rounded-full transition-all"
              style={{
                width: i === step ? 22 : 6,
                background: i === step ? current.accent : "rgba(255,255,255,.22)",
              }}
            />
          ))}
        </div>

        <div className="mt-7 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => close(false)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-xs font-medium text-white/45 transition hover:text-white/80"
          >
            <X className="h-3.5 w-3.5" />
            跳过
          </button>
          <button
            type="button"
            data-testid="first-run-guide-next"
            onClick={() => (last ? close(true) : setStep((s) => s + 1))}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-6 text-sm font-bold text-white shadow-lg transition hover:brightness-110"
            style={{ background: current.accent }}
          >
            {last ? (
              <>
                <SkipForward className="h-4 w-4" />
                进入 Music Holo
              </>
            ) : (
              <>
                继续
                <ChevronRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
        <p className="mt-3 text-[10px] text-white/30">可随时跳过，之后不会再出现</p>
      </div>
    </div>
  );
}
