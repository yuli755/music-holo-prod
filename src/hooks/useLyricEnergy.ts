"use client";

import { useEffect, useRef } from "react";
import { createEqChain } from "@/lib/audioEq";

/** 歌词律动的能量读数（0~1，均经攻击/释放平滑） */
export interface LyricEnergy {
  /** 低频（鼓点/贝斯）：驱动缩放 */
  bass: number;
  /** 中频（人声区）：驱动光晕 */
  mid: number;
  /** 高频（镲/气声）：驱动字距 */
  treble: number;
  /** 总能量：驱动声波条 */
  overall: number;
}

type Shared = {
  ctx: AudioContext;
  analyser: AnalyserNode;
  bin: Uint8Array<ArrayBuffer>;
  consumers: number;
  /** pump 每帧写入的频谱快照（供声波条等消费者同步读取） */
  bins: Uint8Array<ArrayBuffer> | null;
};

/**
 * 全局共享频谱分析：与 [[SoundSpace3D]] 共用同一个 AudioContext/AnalyserNode。
 * createMediaElementSource 每个 audio 元素只允许调用一次，所以两边必须复用同一实例：
 * 谁先创建就写回 audio.__holoCtx/__holoAnalyser，另一方直接接管。
 * 所有消费者共用一个 rAF 循环（约 20fps），能量经「快攻击 / 慢释放」平滑。
 * AudioContext 需用户手势后才起播，被 autoplay 策略挂起时静默跳过，消费端回落静态观感。
 */
const shared = new WeakMap<HTMLAudioElement, Shared>();
const running = new Set<Shared>();
const listeners = new Set<(e: LyricEnergy) => void>();
const sharedEnergy: LyricEnergy = { bass: 0, mid: 0, treble: 0, overall: 0 };
let globalRaf = 0;
let lastPaint = 0;

function ensureShared(audio: HTMLAudioElement): Shared | null {
  const existing = shared.get(audio);
  if (existing) return existing;
  const anyAudio = audio as HTMLAudioElement & { __holoCtx?: AudioContext; __holoAnalyser?: AnalyserNode };
  try {
    let ctx = anyAudio.__holoCtx;
    let analyser = anyAudio.__holoAnalyser;
    if (!ctx || !analyser) {
      ctx = new AudioContext();
      const source = ctx.createMediaElementSource(audio);
      // 三段均衡器插在 source 与 analyser 之间：既不改动频谱读取口径
      // （Analyser 取的是 EQ 之后的信号），也让用户调音立刻作用于输出。
      const eq = createEqChain(ctx);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(eq.bass);
      eq.bass.connect(eq.mid);
      eq.mid.connect(eq.treble);
      eq.treble.connect(analyser);
      analyser.connect(ctx.destination);
      anyAudio.__holoCtx = ctx;
      anyAudio.__holoAnalyser = analyser;
    }
    const s: Shared = {
      ctx,
      analyser,
      bin: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
      consumers: 0,
      bins: null,
    };
    shared.set(audio, s);
    return s;
  } catch {
    return null;
  }
}

/**
 * 原生频谱通路
 * ------------------------------------------------------------------
 * App 内播放走 Media3，WebView 里没有 <audio> 元素，Web Audio 的
 * AnalyserNode 拿不到任何数据 —— 3D 可视化会一直静止。
 * 所以原生侧在音频处理链上做 FFT，把 32 段频带能量推过来，
 * 这里直接注入同一个 sharedEnergy，让全部可视化消费者无需改动即可律动。
 */
let nativeBins: Uint8Array | null = null;
let nativeStamp = 0;
/** 原生频谱的新鲜度上限：超过这个时间没有新数据就认为已停止 */
const NATIVE_STALE_MS = 400;

/** 由原生 spectrum 事件调用，写入最新频带能量（0~255） */
export function pushNativeSpectrum(bands: Uint8Array): void {
  nativeBins = bands;
  nativeStamp = Date.now();
  if (!globalRaf && listeners.size > 0) startPumpLoop();
}

/** 原生频谱是否可用且新鲜 */
export function hasNativeSpectrum(): boolean {
  return nativeBins !== null && Date.now() - nativeStamp < NATIVE_STALE_MS;
}

/** 把一组频带能量折算成 bass/mid/treble/overall 并写入共享能量 */
function applyBands(bin: Uint8Array | number[], n: number): void {
  let bass = 0;
  let mid = 0;
  let treble = 0;
  for (let i = 0; i < n; i++) {
    const v = bin[i] / 255;
    if (i < n * 0.12) bass += v;
    else if (i < n * 0.45) mid += v;
    else treble += v;
  }
  bass /= n * 0.12;
  mid /= n * 0.33;
  treble /= n * 0.55;
  // 快攻击、慢释放：鼓点「顶」出来，回落柔和
  sharedEnergy.bass = Math.max(bass, sharedEnergy.bass * 0.88);
  sharedEnergy.mid = Math.max(mid, sharedEnergy.mid * 0.88);
  sharedEnergy.treble = Math.max(treble, sharedEnergy.treble * 0.88);
  sharedEnergy.overall = (sharedEnergy.bass + sharedEnergy.mid + sharedEnergy.treble) / 3;
  for (const fn of listeners) fn(sharedEnergy);
}

function startPumpLoop(): void {
  if (globalRaf) return;
  globalRaf = requestAnimationFrame(function loop() {
    globalRaf = requestAnimationFrame(loop);
    if (document.hidden) return;
    pump();
  });
}

function pump() {
  const now = performance.now();
  if (now - lastPaint < 50) return; // ~20fps，与逐字染色同档
  lastPaint = now;

  // 原生频谱优先：App 内这是唯一的真实数据来源
  if (hasNativeSpectrum() && nativeBins) {
    applyBands(nativeBins, nativeBins.length);
    return;
  }

  for (const s of running) {
    if (s.ctx.state !== "running") continue;
    s.analyser.getByteFrequencyData(s.bin);
    s.bins = s.bin;
    const n = s.bin.length;
    let bass = 0, mid = 0, treble = 0;
    for (let i = 0; i < n; i++) {
      const v = s.bin[i] / 255;
      if (i < n * 0.12) bass += v;
      else if (i < n * 0.45) mid += v;
      else treble += v;
    }
    bass /= n * 0.12;
    mid /= n * 0.33;
    treble /= n * 0.55;
    // 快攻击、慢释放：鼓点「顶」出来，回落柔和
    sharedEnergy.bass = Math.max(bass, sharedEnergy.bass * 0.88);
    sharedEnergy.mid = Math.max(mid, sharedEnergy.mid * 0.88);
    sharedEnergy.treble = Math.max(treble, sharedEnergy.treble * 0.88);
    sharedEnergy.overall = (sharedEnergy.bass + sharedEnergy.mid + sharedEnergy.treble) / 3;
    for (const fn of listeners) fn(sharedEnergy);
    return; // 同一时刻只有一个播放源
  }
}

/**
 * 尝试建立/接管共享频谱链路并恢复 AudioContext（供 3D 视觉组件挂载时调用）。
 * 浏览器手势策略未放行时保持静默——消费端每帧读取回落为静态观感。
 */
export function ensureLyricSpectrumRunning(getAudio: (() => HTMLAudioElement | null) | undefined): void {
  if (!getAudio || typeof AudioContext === "undefined") return;
  const audio = getAudio();
  if (!audio) return;
  const s = ensureShared(audio);
  if (!s) return;
  if (s.ctx.state === "suspended") void s.ctx.resume().catch(() => {});
}

/**
 * 同步读取当前频谱原始 bin 数据（0~255），供声波条这类自绘消费者使用。
 * 上下文未建立 / 未运行（浏览器自动播放策略挂起）时返回 null，调用方自行回落。
 */
export function getLyricSpectrum(getAudio: (() => HTMLAudioElement | null) | undefined): Uint8Array | null {
  // 原生频谱优先：App 内这是唯一来源
  if (hasNativeSpectrum() && nativeBins) return nativeBins;
  if (!getAudio || typeof AudioContext === "undefined") return null;
  const audio = getAudio();
  if (!audio) return null;
  const s = ensureShared(audio);
  if (!s || s.ctx.state !== "running") return null;
  s.analyser.getByteFrequencyData(s.bin);
  s.bins = s.bin;
  return s.bin;
}

/**
 * 订阅真实频谱能量（写入 ref，不触发 React 渲染）。
 * audio 元素 / 播放状态变化时自动重挂；无音频或不支持 WebAudio 时 ref 保持初值。
 */
export function useLyricEnergy(
  getAudio: (() => HTMLAudioElement | null) | undefined,
  isPlaying: boolean,
  enabled: boolean
): { current: LyricEnergy } {
  const ref = useRef<LyricEnergy>({ bass: 0, mid: 0, treble: 0, overall: 0 });

  useEffect(() => {
    if (!enabled || !isPlaying) return;

    const write = (e: LyricEnergy) => {
      ref.current = { ...e };
    };

    // 原生运行时：没有 <audio> 元素可挂，数据由 pushNativeSpectrum 注入
    const audio = getAudio?.() ?? null;
    if (!audio) {
      listeners.add(write);
      startPumpLoop();
      return () => {
        listeners.delete(write);
        if (listeners.size === 0 && globalRaf) {
          cancelAnimationFrame(globalRaf);
          globalRaf = 0;
        }
      };
    }

    if (typeof AudioContext === "undefined") return;
    const s = ensureShared(audio);
    if (!s) return;
    if (s.ctx.state === "suspended") void s.ctx.resume().catch(() => {});
    s.consumers++;
    running.add(s);
    listeners.add(write);
    startPumpLoop();
    return () => {
      listeners.delete(write);
      s.consumers--;
      if (s.consumers <= 0) running.delete(s);
      if (listeners.size === 0 && globalRaf) {
        cancelAnimationFrame(globalRaf);
        globalRaf = 0;
      }
    };
  }, [getAudio, isPlaying, enabled]);

  return ref;
}

/**
 * 把频谱能量按强度档位写成 CSS 自定义属性，直接作用在目标容器上（绕过 React 渲染）。
 * 目标为空 / 关闭时把变量归零，保证歌词回落到静态观感。
 *   --wave-bass / --wave-mid / --wave-treble / --wave-power ∈ 0~1
 */
export function useLyricWaveVars(
  targetRef: React.RefObject<HTMLElement | null>,
  getAudio: (() => HTMLAudioElement | null) | undefined,
  isPlaying: boolean,
  enabled: boolean,
  strength = 1
): void {
  const energy = useLyricEnergy(getAudio, isPlaying, enabled);

  useEffect(() => {
    const el = targetRef.current;
    if (!el) return;
    const apply = (e: LyricEnergy) => {
      const k = Math.min(1, Math.max(0, strength));
      el.style.setProperty("--wave-bass", (e.bass * k).toFixed(3));
      el.style.setProperty("--wave-mid", (e.mid * k).toFixed(3));
      el.style.setProperty("--wave-treble", (e.treble * k).toFixed(3));
      el.style.setProperty("--wave-power", (e.overall * k).toFixed(3));
    };
    if (!enabled) {
      apply({ bass: 0, mid: 0, treble: 0, overall: 0 });
      return;
    }
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 50) return;
      last = now;
      apply(energy.current);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [targetRef, enabled, strength, energy]);
}
