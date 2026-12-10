"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { isAppRuntime, readNetworkState, onNetworkChange } from "@/lib/appRuntime";
import { registerPlugin } from "@capacitor/core";
import { appLocalStore } from "@/lib/appLocalStore";
import type { LyricLine, LyricLoadState, MusicInfo, RawPlatformTrack, ResolvedAudioResult } from "@/types/music";
import { toMusicInfo, trackKey, type PlayMode, type QualityKey } from "@/lib/platforms";
import { auditTrack, ensurePlayableTrack } from "@/lib/trackNormalize";
import { classifyFailure, shouldAutoSkip, globalFailureMessage } from "@/lib/failureClass";
import { dedupeQueue as dedupeQueueTracks, pickFreshTracks } from "@/lib/queueUtils";
import { catalogService, libraryService, resolveService, type LyricSourceId } from "@/lib/services";
import { attachCharTimings, mergeLyrics } from "@/lib/lrcParser";
import { API, MESSAGE } from "@/lib/constants";
import { PLATFORM_MAP } from "@/lib/platforms";
import { ERROR_CODE, toAppError, type AppError } from "@/lib/errors";
import { decideResumeAction, readBufferedRanges } from "@/lib/mediaSeek";
import { findTrackByKey, nativePrefetchDepth } from "@/lib/nativeQueue";
import { runNativePrefetch, type NativePrefetchSnapshot } from "@/lib/nativePrefetch";
import { KEEP_ALIVE_FREQUENCY_HZ, KEEP_ALIVE_GAIN } from "@/lib/keepAlive";
import {
  loadPlaybackHeartbeat,
  resolveResumeSeconds,
  savePlaybackHeartbeat,
} from "@/lib/playbackHeartbeat";
import { pushNativeSpectrum } from "@/hooks/useLyricEnergy";
import { decideQuality, shouldSwitchQuality, autoQualityApplies } from "@/lib/networkQuality";
import {
  clearPlaybackProgress,
  loadPlaybackProgress,
  loadSettings,
  savePlaybackProgress,
  saveSettings,
  useSettings,
} from "@/lib/settings";
import type { ToastTone } from "./useToast";

export interface PlayerDeps {
  notify: (tone: ToastTone, text: string) => void;
  getSourceId: () => number | null;
  getStrategy: () => "single" | "auto";
  getPublicFallback: () => boolean;
  /** 队列为空时的候选列表（当前视图曲目） */
  getFallbackList: () => RawPlatformTrack[];
  /** 心动模式智能推荐曲目生成器（结合心动偏好、歌手与风格基因） */
  getHeartbeatTrack?: () => RawPlatformTrack | null;
  /** 曲目播放已被记录（真正播出声音后回调一次）：
   *  merged=true 表示合并进了已有流水（只累加次数），playCount 为该条流水的最新次数 */
  onHistoryRecorded?: (info: { track: RawPlatformTrack; merged: boolean; playCount: number }) => void;
  /** 后台（页面不可见）时单曲失败后的自动跳过间隔；返回 0 表示不自动跳过 */
  getAutoSkipDelayMs: () => number;
  /** 页面是否「刚从前台切走不久」：用于判定播放中断是否值得强制重连一次 */
  isPlaybackStalled: () => boolean;
  /** 系统媒体控件要展示的歌词（与其它 getter 一致用函数注入，避免多一层 ref 同步）：
   *  current = 当前句；next = 下一句预告；lines = 展示行数（1 / 2） */
  getMediaLyric: () => { current: string; next: string; lines: 1 | 2 };
  /** 队列播完是否自动续播相似歌曲（订单模式）；缺省视为开 */
  shouldAutoContinue?: () => boolean;
  /** 抓取与种子曲目相似的曲目；失败返回空数组（由播放器回落顺序循环） */
  getSimilarTracks?: (seed: MusicInfo, limit?: number) => Promise<RawPlatformTrack[]>;
}

/** 所有外部直链统一经同源代理，消除 Mixed Content / 防盗链 / CORS / MIME 不确定性 */
const toPlayable = (url: string) => {
  if (!url) return url;
  if (url.startsWith("/") || url.startsWith("blob:") || url.startsWith("data:")) return url;
  // Native WebView is loaded from https://localhost; upgrade resolver HTTP CDN URLs
  // so Android does not reject the stream as mixed content.
  const nativeUrl = isAppRuntime && url.startsWith("http://") ? `https://${url.slice(7)}` : url;
  return isAppRuntime ? nativeUrl : `${API.proxy}?url=${encodeURIComponent(url)}`;
};

const RESOLVE_CACHE = new Map<string,{expires:number,data:ResolvedAudioResult}>();

/** 连续解析/播放失败时最多自动跳过几首，超过即停下提示，避免整队列疯狂空转 */
const AUTO_SKIP_LIMIT = 5;

/**
 * 移动端后台保活用的静音音源
 * ------------------------------------------------------------------
 * 单声道 8kHz 的 1 秒静音 PCM，Base64 内联（无网络请求、无 CORS、体积不到 1KB）。
 * 音量设为接近 0 而不是 0：部分移动端浏览器会把整条音频会话判定为「静音」，
 * 从而不再为它保留后台播放通道，保活也就失效。
 */
const NativeAudio = registerPlugin<{
  load: (o: { url: string; title?: string; artist?: string; artwork?: string; key?: string }) => Promise<unknown>;
  play: () => Promise<unknown>;
  pause: () => Promise<unknown>;
  stop: () => Promise<unknown>;
  seek: (o: { position: number }) => Promise<unknown>;
  setSpectrumEnabled: (o: { enabled: boolean }) => Promise<unknown>;
  /** 一次性替换原生播放列表里「当前曲目之后」的全部预置项（后台自动过渡，不依赖 WebView） */
  setNextItems: (o: {
    items: Array<{ key: string; url: string; title?: string; artist?: string; artwork?: string }>;
    expectedKey?: string;
  }) => Promise<unknown>;
  /** 单曲循环交给原生 REPEAT_MODE_ONE，JS 被冻结也能继续循环 */
  setRepeatOne: (o: { enabled: boolean }) => Promise<unknown>;
  getState: () => Promise<{
    playing?: boolean;
    position?: number;
    duration?: number;
    key?: string;
    url?: string;
    ended?: boolean;
  }>;
  /** 读取并清除「渲染进程死亡后重建」标记：重建过的页面据此自动续播 */
  consumeRendererRecovery: () => Promise<{ recovered?: boolean }>;
  /** 音量 / 倍速同步到原生播放器（App 内音频由 Media3 直接播放，Web 元素不存在） */
  setVolume: (o: { volume: number }) => Promise<unknown>;
  setPlaybackRate: (o: { rate: number }) => Promise<unknown>;
  addListener: (
    event: string,
    callback: (data: {
      playing?: boolean;
      position?: number;
      duration?: number;
      error?: string;
      bands?: string;
      key?: string;
      title?: string;
      artist?: string;
      artwork?: string;
      url?: string;
    }) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}>("NativeAudio");

const SILENT_KEEPALIVE_WAV =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";

/** 保活音频的播放音量：够低听不见，又不至于被系统判定为静音会话 */
const KEEPALIVE_VOLUME = 0.005;

/**
 * WebAudio 保活振荡器的振幅。
 * 1 Hz 低于人耳下限，听不见；振幅必须非零，否则 Chromium 判为静音会话。
 * 参数与依据见 `src/lib/keepAlive.ts`（有单元测试钉住非零下限）。
 */
const KEEPALIVE_TONE_GAIN = KEEP_ALIVE_GAIN;

/**
 * 冷启动续播
 * ------------------------------------------------------------------
 * 换歌时置 true：本次 playUrl 要把进度条拉回上次位置（而不是从 0 开始）。
 * 拉进度必须等 canplay 之后再设 currentTime，过早设置会被 seek 无效化。
 * 拉到位置后立刻复位，保证「用户点别的歌」永远是正常从头播放。
 */
let pendingResumeRef: { seconds: number } | null = null;

/**
 * 自动降级判定：媒体错误码 3/4 属于「数据/格式不支持」，
 * 换成有损格式（320k mp3）往往能救回来，而 NETWORK(2) 重试同格式即可。
 */
const isFormatDegradable = (code: number | undefined) => code === 3 || code === 4;

/**
 * 统一播放器内核
 * 职责：音频生命周期、解析编排、媒体容灾、队列调度、歌词同步、会话持久化
 */
export function usePlayer(deps: PlayerDeps) {
  const [currentTrack, setCurrentTrack] = useState<MusicInfo | null>(null);
  const [resolved, setResolved] = useState<ResolvedAudioResult | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [playbackRate, setPlaybackRate] = useState(1);
  const playbackRateRef = useRef(1);
  const [playMode, setPlayMode] = useState<PlayMode>("order");
  const [quality, setQuality] = useState<QualityKey>("320k");
  const [queue, setQueueState] = useState<RawPlatformTrack[]>([]);
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [lyricLoadState, setLyricLoadState] = useState<LyricLoadState>("idle");
  const lyricRequestRef = useRef(0);
  /** 歌词实际来源（跨平台回退时 UI 标注用；null 表示未知/未加载） */
  const [lyricSource, setLyricSource] = useState<LyricSourceId | null>(null);
  const [failure, setFailure] = useState<(AppError & { raw?: unknown }) | null>(null);
  /**
   * 最近一次失败（不会被自动跳歌清掉）。
   *
   * 为什么需要：单曲失败会自动跳下一首，而跳歌会 `setFailure(null)`，
   * 于是「详情」入口在几百毫秒内就消失，用户根本来不及点，诊断信息等于白收集。
   * 这份记录保留到下一次成功播放，保证失败原因随时可查。
   */
  const [lastFailure, setLastFailure] = useState<(AppError & { trackLabel?: string }) | null>(null);
  /** 本次播放是否由「重试」触发（成功后给一次性正反馈） */
  const retryingRef = useRef(false);
  /** 无感换源阶段，供播放器轻量反馈与真机验收观测。 */
  const [recoveryState, setRecoveryState] = useState<"idle" | "recovering" | "failed">("idle");
  const [failedKeys, setFailedKeys] = useState<Set<string>>(new Set());
  /** 移动端后台保活是否已就绪（静音音频会话已开启） */
  const [keepAliveReady, setKeepAliveReady] = useState(false);
  /** 用户是否开启了移动端后台保活（默认开启；桌面端开启也无副作用） */
  const [appSettings] = useSettings();
  const keepAliveEnabled = appSettings.floating.mobileKeepAlive ?? true;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const tokenRef = useRef(0);
  const rawRef = useRef<RawPlatformTrack | null>(null);
  const infoRef = useRef<MusicInfo | null>(null);
  const queueRef = useRef<RawPlatformTrack[]>([]);
  const modeRef = useRef<PlayMode>("order");
  const qualityRef = useRef<QualityKey>("320k");
  const volumeRef = useRef(0.8);
  const endedRef = useRef<() => void>(() => {});
  /** 最近一次已处理的 ended（原生 key + 时间），用于去重延迟/重复事件 */
  const lastEndedRef = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const candidatesRef = useRef<string[]>([]);
  const triedRef = useRef<Set<string>>(new Set());
  const altTriedRef = useRef(false);
  /** 已经因「设备无法解码」而降级重试过的曲目（platform:id:quality），避免反复降级 */
  const degradedRef = useRef<Set<string>>(new Set());
  /** 已经因「流被中断」而强制重连过的曲目 id */
  const reconnectRef = useRef<Set<string>>(new Set());
  /**
   * 卡顿自愈的定时器与计数。
   *
   * 背景：`error` 只在「彻底失败」时触发；而用户感知到的「卡顿」是
   * 缓冲饥饿（buffer starving），浏览器只派发 `waiting` / `stalled`，
   * 之后如果网络没恢复就会一直卡着 —— 既不报错、也不会自己续上。
   * 之前的实现完全没监听这两个事件，所以一卡就是「干等」。
   *
   * 这里做的是「原地重连」而不是「切歌」：记住当前进度，超时后重新
   * load() + seek 回去 + play()，用户最多听漏 1 秒，而不是被跳掉一整首。
   */
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 同一次卡顿只原地重连一次，避免网络真断时反复重连抽动 */
  const stallRetriedRef = useRef(false);
  /** 保活音频（接近无声、循环播放） */
  const keepAliveRef = useRef<HTMLAudioElement | null>(null);
  /**
   * App 内真正起作用的保活：WebAudio 振荡器。
   * Android WebView 对「隐藏超过几分钟且没有活跃音频输出」的页面会进入 page freeze，
   * 之后 timer / fetch / 桥回调全部停摆，原生换歌后的预解析就断了。
   * 振荡器必须是**非零振幅**：Chromium 按输出功率判定「是否在发声」，全零输出会被
   * 判为静音、放弃音频焦点（真机 23:54:08 可见 AudioFocusDelegate 请求后 31ms 放弃），
   * 随后页面照样被冻结。这里用 1 Hz 正弦 —— 远低于人耳下限，听不见，但功率充足。
   * 注意：零长度静音 <audio>（keepAliveRef）不会产生输出流，不触发这条豁免。
   */
  const keepAliveCtxRef = useRef<AudioContext | null>(null);
  const keepAliveOscRef = useRef<OscillatorNode | null>(null);
  /** 最近一次解析结果：冷启动恢复时用来判断「当前是否已经有可播的流」 */
  const resolvedRef = useRef<ResolvedAudioResult | null>(null);
  /** resumeLastSession 的引用：供 page.tsx 在会话恢复后调用 */
  const resumeRef = useRef<() => void>(() => {});
  /** startKeepAlive 的引用：音频实例只在首次创建，需通过 ref 拿到最新实现 */
  const startKeepAliveRef = useRef<() => void>(() => {});
  /** 保活开关的引用：同上，供音频事件读取 */
  const keepAliveEnabledRef = useRef(true);
  /** play 的引用：媒体容灾在最后一步需要强制重连当前曲目 */
  const playRef = useRef<
    (raw: RawPlatformTrack, opts?: { addToQueue?: boolean; resumeAt?: number }) => Promise<void>
  >(
    async () => {}
  );
  const nativeRecoverRef = useRef<() => Promise<void>>(async () => {});
  const depsRef = useRef(deps);
  /** 预解析下一首的引用：ended 监听等早于定义处的地方通过它拿最新实现 */
  const preResolveNextRef = useRef<() => void>(() => {});
  /** 原生自己推进到下一首后，网页接管状态（找曲目 + 同步 UI/歌词） */
  const adoptNativeTrackRef = useRef<(raw: RawPlatformTrack, url?: string) => void>(() => {});
  /** 预置序列的版本号：切歌/重建时让上一轮串行解析作废 */
  const prefetchTokenRef = useRef(0);
  /** 连续「解析/播放失败」计数（自动跳过死循环保护），真正播出声音后清零 */
  const autoSkipRef = useRef(0);
  /** step 的引用：step 定义在后方，失败回调需要提前拿到它 */
  const stepRef = useRef<(dir: 1 | -1) => void>(() => {});
  /** toggle 的引用：系统媒体控件（play/pause）需要调用它 */
  const toggleRef = useRef<() => void>(() => {});
  /** 进度/时长的引用：setPositionState 与 seekforward/backward 需要同步读取 */
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  /** MediaSession.metadata 上次刷新时间：逐字歌词的刷新节流锚点 */
  const lastMediaMetaAtRef = useRef(0);
  /** 上一次写入 MediaSession 的元数据内容键：内容没变就不重建 MediaMetadata */
  const lastMediaMetaKeyRef = useRef("");
  /** 上一次写入的播放状态，避免每秒重复赋值 */
  const lastMediaPlaybackStateRef = useRef<MediaSessionPlaybackState | null>(null);
  /** 上一次写入的进度（整秒），避免同一秒内重复 setPositionState */
  const lastMediaPositionSecRef = useRef(-1);
  /** 最近一次记录过播放的曲目：用于「真正播出声音后」刷新最近播放列表 */
  const playedKeyRef = useRef<string | null>(null);
  /** 冷启动续播位置：原生侧推迟到用户点播放时才装载，先记在这里 */
  const resumeSecondsRef = useRef(0);
  const historyReloadRef = useRef(deps.onHistoryRecorded);
  const queueRevisionRef = useRef(0);
  const nativeConfigurationRef = useRef<{ revision: number; policy: string } | null>(null);
  const queueNeedsClearRef = useRef(false);

  // Update the authoritative queue immediately: an older resolver can finish before React's next effect.
  const setQueue = useCallback<Dispatch<SetStateAction<RawPlatformTrack[]>>>((update) => {
    const next = typeof update === "function" ? update(queueRef.current) : update;
    if (next === queueRef.current) return;
    queueRef.current = next;
    queueRevisionRef.current += 1;
    prefetchTokenRef.current += 1;
    setQueueState(next);
    if (isAppRuntime) appLocalStore.setQueue(next);
  }, []);

  useEffect(() => {
    if (isAppRuntime) { try { setQueue((current) => current.length ? current : appLocalStore.queue()); } catch {} }
    // setQueue 是 useState 的 setter，标识稳定，加入依赖不会改变执行次数
  }, [setQueue]);

  useEffect(() => {
    if (!isAppRuntime) return;
    const sub = NativeAudio.addListener("progress", (data) => {
      const positionSec = Number(data.position || 0) / 1000;
      const durationSec = Number(data.duration || 0) / 1000;
      const playing = Boolean(data.playing);

      /**
       * 原生 progress 每 500ms 到达一次。原先这里无条件写三个 state，
       * 等于每秒两次把整棵播放器子树（含歌词、可视化）推上重渲染 ——
       * 真机实测这正是播放时的卡顿来源。
       *
       * 现在只在值真的变化时写入：
       *  - 位置按整秒粒度比较（UI 只显示到秒，亚秒级更新没人看得见）；
       *  - duration 与 playing 本来就很少变，做等值判断即可跳过。
       */
      setCurrentTime((prev) =>
        Math.floor(prev) === Math.floor(positionSec) ? prev : positionSec
      );
      setDuration((prev) => (Math.abs(prev - durationSec) < 0.5 ? prev : durationSec));
      setIsPlaying((prev) => (prev === playing ? prev : playing));

      /**
       * 保活兜底：系统可能把 AudioContext 挂起（音频焦点抖动、进程被压）。
       * 原生 progress 每 500ms 来一次，是恢复它的最便宜时机。
       */
      if (playing) {
        const kaCtx = keepAliveCtxRef.current;
        if (kaCtx && kaCtx.state === "suspended") void kaCtx.resume().catch(() => {});
      }

      // 播放心跳：锁屏时无线 ADB 会断开，靠应用自己留痕才能回溯后台播放是否连续
      if (playing) savePlaybackHeartbeat(infoRef.current?.name || "", positionSec);
    });
    const errors = NativeAudio.addListener("error", (data) => {
      if (data.error) {
        setRecoveryState("recovering");
        depsRef.current.notify("info", "正在切换音源…");
        void nativeRecoverRef.current();
      }
    });

    /**
     * 一曲放完 → 自动续播下一首。
     *
     * 这条监听之前是缺的：Web 端靠 `<audio>` 的 onended 推进队列，
     * 但 App 内走原生 Media3，WebView 里没有 audio 元素，
     * 那个回调永远不会触发 —— 表现就是「播完就停，不放下一首」。
     * 原生侧本来就在 STATE_ENDED 时推送了 ended 事件，这里接上即可，
     * 并且复用与 Web 端完全相同的 endedRef 逻辑（含播放模式、队列推进）。
     */
    const ended = NativeAudio.addListener("ended", (data) => {
      /**
       * 同一个原生 ended 只处理一次：恢复前台时 onVisible 会主动读一次原生状态，
       * 若队列里还挂着一条延迟送达的 ended 事件，重复推进会多跳一首。
       */
      const key = String(data?.key || "");
      const now = Date.now();
      if (key && key === lastEndedRef.current.key && now - lastEndedRef.current.at < 5_000) {
        return;
      }
      lastEndedRef.current = { key, at: now };
      endedRef.current();
    });

    /**
     * 原生自己完成了队列推进（见 NativeAudioPlugin#advanceToPendingNext）。
     * 网页只接管状态：定位曲目、刷新 UI 与歌词，并继续为下一首预解析。
     */
    const advanced = NativeAudio.addListener("advanced", (data) => {
      const key = String(data.key || "");
      const list = queueRef.current.length ? queueRef.current : depsRef.current.getFallbackList();
      const raw = findTrackByKey(list, key);
      if (!raw) return;
      adoptNativeTrackRef.current(raw, data.url ? String(data.url) : undefined);
    });

    /**
     * 回到前台时对齐原生；切到后台时趁 JS 还能跑，立刻把原生预置加深。
     *
     * WebView 冻结期间 ended/advanced 事件可能已经送达但没被处理（或直接丢失），
     * 只靠事件会停在上一首，必须主动读一次原生状态补齐。
     * 而进入后台后网页随时可能被冻结，再也没机会补货 —— 真机「挂后台只播
     * 1~3 首就停」正是缓冲耗尽的时刻，所以这里必须先手加深。
     */
    const onVisibility = () => {
      if (document.visibilityState !== "visible") {
        preResolveNextRef.current();
        return;
      }
      void NativeAudio.getState()
        .then((state) => {
          if (!state) return;
          const key = typeof state.key === "string" ? state.key : "";
          const cur = infoRef.current;
          if (key && cur && key !== trackKey(cur.platform, cur.id)) {
            const list = queueRef.current.length ? queueRef.current : depsRef.current.getFallbackList();
            const raw = findTrackByKey(list, key);
            if (raw) {
              adoptNativeTrackRef.current(raw, typeof state.url === "string" ? state.url : undefined);
            }
          }
          if (state.ended === true) {
            const now = Date.now();
            if (key && key === lastEndedRef.current.key && now - lastEndedRef.current.at < 5_000) return;
            lastEndedRef.current = { key, at: now };
            endedRef.current();
          }
        })
        .catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisibility);

    /**
     * 原生频谱 → 前端共享能量。
     * App 内 WebView 没有 <audio> 元素，Web Audio 拿不到数据，
     * 沉浸式 3D 可视化只能靠这条通路才会真正跟着音乐律动。
     */
    const spectrum = NativeAudio.addListener("spectrum", (data) => {
      if (!data.bands) return;
      const parts = data.bands.split(",");
      const bins = new Uint8Array(parts.length);
      for (let i = 0; i < parts.length; i++) bins[i] = Number(parts[i]) || 0;
      pushNativeSpectrum(bins);
    });

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      void sub.then((listener) => listener.remove());
      void errors.then((listener) => listener.remove());
      void ended.then((listener) => listener.remove());
      void advanced.then((listener) => listener.remove());
      void spectrum.then((listener) => listener.remove());
    };
  }, []);

  useEffect(() => {
    playbackRateRef.current = playbackRate;
    modeRef.current = playMode;
    infoRef.current = currentTrack;
    qualityRef.current = quality;
    volumeRef.current = volume;
    currentTimeRef.current = currentTime;
    durationRef.current = duration;
    depsRef.current = deps;
    resolvedRef.current = resolved;
    // 帧后同步外部回调：渲染期读写 ref 会被 react-hooks/refs 判定为不安全
    historyReloadRef.current = deps.onHistoryRecorded;
  }, [playbackRate, queue, playMode, currentTrack, quality, volume, currentTime, duration, resolved, deps]);

  /**
   * 单曲循环交给原生 REPEAT_MODE_ONE：这样息屏/后台 WebView 被冻结时
   * 也会一直循环，不再依赖网页收到 ended 后 seek(0) 重播。
   */
  useEffect(() => {
    if (!isAppRuntime) return;
    void NativeAudio.setRepeatOne({ enabled: playMode === "single" }).catch(() => {});
    if (playMode !== "single") preResolveNextRef.current();
  }, [playMode]);

  /**
   * 播放落库 + 上报：每首歌只在「真正播出声音」后回调一次。
   * 为什么不写在 play() 里：play() 也会被预解析、失败重试、恢复会话调用，
   * 在这些时机上报会把「并未实际播放」的曲目也算进播放历史与播放次数。
   */
  const markPlayed = useCallback(() => {
    const raw = rawRef.current;
    if (!raw) return;
    const key = trackKey(raw.platformId, raw.id);
    if (playedKeyRef.current === key) return;
    playedKeyRef.current = key;
    void libraryService.recordPlay(raw).then((res) => {
      const cb = historyReloadRef.current;
      if (cb) cb({ track: raw, merged: !!res?.merged, playCount: res?.playCount ?? 1 });
    });
  }, []);

  /** 供音频事件（ontimeupdate）调用；音频实例只需创建一次，故通过 ref 间接引用最新实现 */
  const markPlayedRef = useRef(markPlayed);

  useEffect(() => {
    markPlayedRef.current = markPlayed;
  }, [markPlayed]);

  /* ---------------- 解析/播放失败：自动跳过下一首 ---------------- */
  const autoSkipOnFailure = useCallback((info: MusicInfo | null, reason: string): boolean => {
    // 网络已断开时连跳没有意义：每一首都会因为同样的原因失败
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      depsRef.current.notify("err", globalFailureMessage("global"));
      return false;
    }
    const list = queueRef.current.length ? queueRef.current : depsRef.current.getFallbackList();
    // 上限同时受「队列长度」与「AUTO_SKIP_LIMIT」约束，杜绝死循环
    const limit = Math.min(AUTO_SKIP_LIMIT, Math.max(list.length, 1));

    if (autoSkipRef.current >= limit) {
      autoSkipRef.current = 0;
      depsRef.current.notify("err", `已连续自动跳过 ${limit} 首，暂停切换，请手动换一首试试`);
      return false;
    }
    autoSkipRef.current += 1;
    const name = info?.name ? `《${info.name}》` : "当前歌曲";
    depsRef.current.notify("info", `${name}${reason}，已自动跳过并尝试下一首`);
    // 稍作延迟：先让失败态渲染出来，避免视觉上「闪一下」直接跳走。
    // 移动端风险：页面被冻结时 setTimeout 秒回，而每次切歌都要重新解析 + 拉流，
    // 于是整队列会在用户看不见时飞快空转掉。故后台按「跳过间隔」节流。
    const delay = document.visibilityState === "visible" ? 600 : depsRef.current.getAutoSkipDelayMs();
    globalThis.setTimeout(() => stepRef.current(1), delay);
    return true;
  }, []);

  /* ---------------- 媒体容灾 ---------------- */
  /** 出错的音频元素是否仍是当前曲目的播放元素（切歌后旧元素的 error 事件应被忽略） */
  const isCurrentAudio = (audio: HTMLAudioElement) => audioRef.current === audio;

  const handleMediaError = useCallback(async (audio: HTMLAudioElement) => {
    const info = infoRef.current;
    if (isCurrentAudio(audio)) setRecoveryState("recovering");
    const tried = triedRef.current;
    const pending = candidatesRef.current;

    // 0) 格式/解码不支持（MEDIA_ERR_DECODE=3、MEDIA_ERR_SRC_NOT_SUPPORTED=4）：
    //    优先降级到有损音质重试一次。移动端浏览器对某些容器/编码支持不如桌面，
    //    原样重试同一个 URL 必然再次失败，降级往往能直接救回来。
    if (isFormatDegradable(audio.error?.code) && info && infoRef.current) {
      const lower = (
        qualityRef.current === "flac" || qualityRef.current === "320k" ? "128k" : "flac"
      ) as QualityKey;
      const degradeKey = `${info.platform}:${info.id}:${lower}`;
      if (qualityRef.current !== lower && !degradedRef.current.has(degradeKey) && isCurrentAudio(audio)) {
        degradedRef.current.add(degradeKey);
        const res = await resolveService.resolve({
          musicInfo: info,
          sourceId: depsRef.current.getStrategy() === "single" ? depsRef.current.getSourceId() : null,
          sourceMode: depsRef.current.getStrategy(),
          quality: lower,
          publicFallback: depsRef.current.getPublicFallback(),
        });
        const url = res.ok ? res.data?.url : undefined;
        if (url && isCurrentAudio(audio)) {
          candidatesRef.current = (res.data?.candidates ?? [])
            .map((c) => toPlayable(c.url))
            .filter((u) => u !== toPlayable(url));
          tried.add(toPlayable(url));
          audio.src = toPlayable(url);
          audio.load();
          void audio.play().catch(() => {});
          setRecoveryState("idle");
           depsRef.current.notify("info", `当前音质在本设备无法解码，已自动降级为 ${lower}`);
          return;
        }
      }
    }

    // 1) 先尝试解析时附带的其他通道
    while (pending.length > 0) {
      const next = toPlayable(pending.shift() as string);
      if (tried.has(next)) continue;
      tried.add(next);
      audio.src = next;
      audio.load();
      void audio.play().catch(() => {});
      setRecoveryState("idle");
      depsRef.current.notify("info", MESSAGE.linkExpired);
      return;
    }

    // 2) 候选耗尽：按需请求备选直链
    if (info && !altTriedRef.current) {
      altTriedRef.current = true;
      const res = await resolveService.alternates(info, qualityRef.current, Array.from(tried));
      const fresh = res.data.map((c) => toPlayable(c.url)).filter((u) => !tried.has(u));
      if (fresh.length > 0) {
        const [first, ...rest] = fresh;
        candidatesRef.current = rest;
        tried.add(first);
        audio.src = first;
        audio.load();
        void audio.play().catch(() => {});
        setRecoveryState("idle");
        depsRef.current.notify("info", MESSAGE.linkExpired);
        return;
      }
    }

    // 3) 全部失败：标记为坏源，并自动跳到下一首。
    //    关键链路加固：本页的音频是「同源代理流」，服务端一旦重启/部署，
    //    旧的连接会被掐断；浏览器对这类中断可能只报 MEDIA_ERR_SRC_NOT_SUPPORTED(4)，
    //    若不在此处补一次强制重连，用户会看到「莫名停住不再自动续播」。
    if (info && isCurrentAudio(audio) && depsRef.current.isPlaybackStalled()) {
      if (!reconnectRef.current.has(info.id)) {
        reconnectRef.current.add(info.id);
        const raw = rawRef.current;
        if (raw) {
          // 后台中断自愈：把进度条接到当前秒数，用户最多只漏听十几秒
          const at = audioRef.current?.currentTime ?? 0;
          void playRef.current(raw, { addToQueue: false, resumeAt: at > 3 ? at : undefined });
          return;
        }
      }
    }

    setIsPlaying(false);
    setRecoveryState("failed");
    const err = toAppError(MESSAGE.linkExhausted(tried.size), ERROR_CODE.NO_AUDIO_URL);
    setFailure(err);
    if (info) setFailedKeys((prev) => new Set(prev).add(trackKey(info.platform, info.id)));
    depsRef.current.notify("err", err.title);
    autoSkipOnFailure(info, err.title);
  }, [autoSkipOnFailure]);

  /* ---------------- 移动端后台保活 ---------------- */
  /**
   * 保活（上限策略）：在用户手势栈内开启一道接近无声的静音音频，
   * 让本页持续持有「正在发声的音频会话」。
   *
   * 为什么这么做：移动端浏览器在息屏 / 切到别的 App 之后会冻结后台页面
   * （定时器停摆、网络被掐），主播放器于是被系统挂起甚至直接杀死。
   * 一旦页面里存在被系统识别为「活跃媒体会话」的音频，浏览器就会为它保留后台通道，
   * 主音频流得以续传、MediaSession 的锁屏歌词也才有东西可显示。
   *
   * 保底策略（页面被彻底冻结 / 被系统回收）在 page.tsx 的 onHistoryRecorded 里：
   * 回前台时检测到「进度长时间没走」会强制重连一次，让用户最多听漏十几秒。
   *
   * 必须在「用户点击播放」的同一次调用栈内调用，await 之后就丢手势窗口了。
   */
  /**
   * 启动 WebAudio 保活（见 keepAliveCtxRef 注释）。
   * 必须在用户手势的调用栈里创建/恢复 AudioContext，否则会被挂起。
   */
  const startWebAudioKeepAlive = useCallback(() => {
    if (!isAppRuntime) return;
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = keepAliveCtxRef.current ?? new Ctor();
      keepAliveCtxRef.current = ctx;
      if (ctx.state !== "running") void ctx.resume().catch(() => {});
      if (!keepAliveOscRef.current) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        /**
         * 1 Hz + 0.1 振幅：低于人耳下限，物理上听不见，但输出功率足够让
         * Chromium 判定页面「正在发声」而不冻结。不能设 0（见上方注释）。
         */
        gain.gain.value = KEEPALIVE_TONE_GAIN;
        osc.frequency.value = KEEP_ALIVE_FREQUENCY_HZ;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        keepAliveOscRef.current = osc;
      }
    } catch {
      /* WebAudio 不可用：退回预置深度兜底，不影响主播放 */
    }
  }, []);

  const startKeepAlive = useCallback(() => {
    const ka = keepAliveRef.current ?? new Audio();
    keepAliveRef.current = ka;
    ka.loop = true;
    ka.preload = "auto";
    ka.volume = KEEPALIVE_VOLUME;
    if (!ka.src) ka.src = SILENT_KEEPALIVE_WAV;
    // 静音音频出错不影响主播放：吞掉即可，绝不提示、绝不重试
    ka.onerror = () => {};
    // 保活音频被系统回收（掉线）时同步掉状态，供设置面板如实显示
    ka.onpause = () => setKeepAliveReady(false);
    void ka.play().then(
      () => setKeepAliveReady(true),
      () => setKeepAliveReady(false)
    );
    startWebAudioKeepAlive();
    // 保活不接管主音频：主播放器的 play() 由 play()/toggle() 自己发起
  }, [startWebAudioKeepAlive]);

  // 卸载即彻底关停保活音频：不关的话一个静音音频会话会一直挂在系统里
  useEffect(() => {
    return () => {
      const osc = keepAliveOscRef.current;
      keepAliveOscRef.current = null;
      try {
        osc?.stop();
      } catch {
        /* 已停止则忽略 */
      }
      const ctx = keepAliveCtxRef.current;
      keepAliveCtxRef.current = null;
      void ctx?.close().catch(() => {});

      const ka = keepAliveRef.current;
      keepAliveRef.current = null;
      if (!ka) return;
      ka.onpause = null;
      ka.pause();
      ka.removeAttribute("src");
    };
  }, []);

  /** 后台保活看门狗：页面不可见时每分钟复核一次，音频会话被系统收回时悄悄重启。
   *  这里用 ref 调用 startKeepAlive，避免把它拖进下方 play/toggle 的依赖链。 */
  useEffect(() => {
    startKeepAliveRef.current = startKeepAlive;
    keepAliveEnabledRef.current = keepAliveEnabled;
  }, [startKeepAlive, keepAliveEnabled]);

  useEffect(() => {
    if (!keepAliveEnabled) return;
    const id = globalThis.setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") return;
      if (keepAliveRef.current?.paused !== false) {
        void keepAliveRef.current?.play().then(
          () => setKeepAliveReady(true),
          () => setKeepAliveReady(false)
        );
      }
    }, 60_000);
    return () => globalThis.clearInterval(id);
  }, [keepAliveEnabled]);

  /* ---------------- 音频实例 ---------------- */
  const ensureAudio = useCallback(() => {
    if (audioRef.current) return audioRef.current;
    const a = new Audio();
    a.preload = "auto";
    a.crossOrigin = "anonymous"; // 允许 Web Audio 读取频谱（3D 声场）
    // 关键：声明「本页将在无可视界面时继续播放音频」。
    // 移动端浏览器会据此为页面保留一条后台媒体通道，而不是在息屏 / 切走时冻结页面。
    try {
      (a as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      (
        a as HTMLAudioElement & { setAttribute(n: string, v: string): void }
      ).setAttribute("webkit-playsinline", "true");
    } catch {
      /* 老浏览器不识别，忽略即可 */
    }
    a.volume = volumeRef.current;
    a.playbackRate = playbackRateRef.current;
    a.ontimeupdate = () => {
      // 浏览器 timeupdate 约每 250ms 触发；UI 只显示到秒，跨秒才重渲染
      setCurrentTime((prev) =>
        Math.floor(prev) === Math.floor(a.currentTime) ? prev : a.currentTime
      );
      // 真正播出声音（进度越过 1s）才判定链路健康，清零连续失败计数
      if (a.currentTime > 1 && autoSkipRef.current !== 0) autoSkipRef.current = 0;
      // 同一首歌只上报一次，避免拖动进度条把播放次数刷成几十次
      if (a.currentTime > 1) markPlayedRef.current();
    };
    a.onloadedmetadata = () => Number.isFinite(a.duration) && setDuration(a.duration);
    a.ondurationchange = () => Number.isFinite(a.duration) && setDuration(a.duration);
    a.oncanplay = () => {
      // 已续上流：解除「流中断」标记，避免下次误判为需要强制重连
      const info = infoRef.current;
      if (info) reconnectRef.current.delete(info.id);
    };
    // 事件在「加载/切源」时会先派发 emptied/abort，紧跟着才是 error。
    // 不加这段过滤会把每次正常切歌都当成一次播放失败（移动端尤其明显）。
    let emptyAt = 0;
    a.onemptied = () => {
      emptyAt = performance.now();
    };
    a.onabort = () => {
      emptyAt = performance.now();
    };
    a.onplay = () => {
      setIsPlaying(true);
      // 每次真正进入播放态（含复播、从后台恢复）都复核一次保活会话
      if (keepAliveEnabledRef.current) startKeepAliveRef.current();
    };
    /**
     * 卡顿自愈的辅助函数必须定义在事件绑定之前：下面 onplaying / onpause
     * 都会用到 clearStallTimer，而 const 存在暂时性死区（TDZ），
     * 定义在后面的写法会直接抛 ReferenceError。
     */
    const clearStallTimer = () => {
      if (stallTimerRef.current) {
        clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
    };
    a.onpause = () => {
      setIsPlaying(false);
      // 暂停后不该再判定「卡顿」：用户主动停的，网络恢复也没意义
      clearStallTimer();
    };
    a.onplaying = () => { setIsPlaying(true); clearStallTimer(); };
    /**
     * 卡顿自愈：缓冲饥饿时 `waiting` / `stalled` 会派发，`playing` / `canplay` 表示已续上。
     *
     * 判定要求同时满足，才认为「真的卡住了」：
     *   1. 处于播放态（暂停/拖动中的等待是正常的，不该重连）
     *   2. 距离加载/切歌已超过 1 秒（避免把正常首帧加载当成卡顿）
     *   3. 持续 3 秒仍未恢复（短暂的网络抖动浏览器自己能续上，不必插手）
     *   4. 同一首曲目本次播放只重连一次（网络真断时避免反复抽动）
     *
     * 重连方式：记住 currentTime → 重新 load() → seek 回去 → play()。
     * 这样是「从断点原地续上」，不会像切歌那样让用户丢掉整首进度。
     */
    const armStallTimer = () => {
      clearStallTimer();
      stallTimerRef.current = setTimeout(() => {
        stallTimerRef.current = null;
        // 定时器到点时再复核一次状态，期间可能已经自己续上了
        if (a.paused || a.ended || !a.src) return;
        if (a.readyState >= 3) return; // HAVE_FUTURE_DATA 及以上：其实不卡
        const info = infoRef.current;
        if (!info || stallRetriedRef.current) return;

        stallRetriedRef.current = true;
        const resumeAt = a.currentTime;
        try {
          a.load();
          /* 断点重连同样要「seek 完再起播」，不能只 seek。
           * 这里曾是 `a.oncanplay = () => { currentTime = resumeAt }`，
           * 有两个毛病（与 playUrl 的恢复逻辑同源，一并修掉）：
           *   1. seek 到未缓冲区域后浏览器进入缓冲等待态，原先那次
           *      play() 已经 resolve，没人再推一把就会一直卡着；
           *   2. 赋值 oncanplay 顶掉了 ensureAudio 里清除 reconnectRef 的处理器。
           * 改用一次性监听 + 显式重播，并用纯函数判断 seek 是否必须。 */
          let seekIssued = false;
          const rejoin = () => {
            const decision = decideResumeAction({
              readyState: a.readyState,
              currentTime: a.currentTime,
              target: resumeAt,
              buffered: readBufferedRanges(a.buffered),
              seekIssued,
            });
            if (decision.action === "wait") return;
            const cur = infoRef.current;
            if (cur && decision.action !== "reload") reconnectRef.current.delete(cur.id);
            if (decision.action === "reload" && !seekIssued) {
              seekIssued = true;
              try {
                a.load();
              } catch {
                /* 交给 error 容灾链路 */
              }
              void a.play().catch(() => {});
              return;
            }
            if (decision.action === "seek" || decision.action === "seek-then-replay") {
              seekIssued = true;
              try {
                a.currentTime = resumeAt;
                setCurrentTime(resumeAt);
              } catch {
                /* 极端情况会被重置为 0，不影响继续播放 */
              }
            }
            void a.play().catch(() => {
              /* 自动播放被拦时保持静默，用户再点播放即可 */
            });
          };
          a.addEventListener("loadedmetadata", rejoin, { once: true });
          a.addEventListener("canplay", rejoin, { once: true });
          rejoin();
        } catch {
          /* load 抛错说明流已不可用，交给既有的 error 容灾链路 */
        }
        depsRef.current.notify("info", "网络有点慢，已从断点自动续上");
      }, 3000);
    };
    a.onwaiting = () => {
      if (a.paused || a.ended) return;
      armStallTimer();
    };
    a.onstalled = () => {
      if (a.paused || a.ended) return;
      armStallTimer();
    };
    // 只用于监视媒体是否稳定（不改变网络优先级）
    a.onprogress = () => clearStallTimer();
    a.onended = () => endedRef.current();
    a.onerror = () => {
      if (!a.src || performance.now() - emptyAt < 400) return;
      const code = a.error?.code ?? 0;
      const detail = a.error?.message || `媒体错误 ${code}`;
      depsRef.current.notify("err", `音频加载失败：${detail}`);
      void fetch("/api/health/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpointId: `playback:${infoRef.current?.id || "unknown"}`, scope: "playback", ok: false, error: detail, platform: infoRef.current?.platform, quality: qualityRef.current }) }).catch(() => {});
      void handleMediaError(a);
    };
    audioRef.current = a;
    return a;
  // 备注：这里经 ref 调用 startKeepAlive（它在下方定义），故不进依赖数组；
  // 该回调只创建一次，靠 ref 读取最新实现即可（react-hooks/refs 要求写入发生在 effect 内）。
  }, [handleMediaError]);

  const playUrl = useCallback(
    (url: string, candidates?: Array<{ url: string }>) => {
      const playable = toPlayable(url);
      triedRef.current = new Set([playable]);
      altTriedRef.current = false;
      candidatesRef.current = (candidates ?? [])
        .map((c) => toPlayable(c.url))
        .filter((u, i, arr) => u !== playable && arr.indexOf(u) === i);
      const resume = pendingResumeRef;
      pendingResumeRef = null;
      const resumeAt = resume && resume.seconds > 0 ? resume.seconds : 0;
      if (isAppRuntime) {
        const cur = rawRef.current;
        void NativeAudio.load({
          url,
          title: infoRef.current?.name || "Music Holo",
          artist: infoRef.current?.artist || "",
          artwork: rawRef.current?.picUrl || "",
          // 原生侧记下曲目标识，供前台恢复时对齐「原生播到哪一首」
          key: cur ? trackKey(cur.platformId, cur.id) : undefined,
        })
          /*
           * 续播位置必须在起播前交给原生。
           * 原先这条链路只给网页 <audio> 用 resumeAt，App 内走原生 ExoPlayer
           * 时参数被直接丢弃，结果「恢复上次播放」永远从 0 开始。
           */
          .then(() => (resumeAt > 0 ? NativeAudio.seek({ position: Math.round(resumeAt * 1000) }) : null))
          .then(() => NativeAudio.play())
          .then(() => depsRef.current.notify("ok", "原生播放器已开始播放"))
          .catch((err) => {
            setIsPlaying(false);
            setRecoveryState("recovering");
            depsRef.current.notify("info", "正在切换音源…");
            void nativeRecoverRef.current();
          });
        setIsPlaying(true);
        return;
      }
      const a = ensureAudio();
      // 换歌了：这首先是新的一次播放机会，重新给「卡顿原地重连」配额
      stallRetriedRef.current = false;
      if (stallTimerRef.current) {
        clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
      /**
       * 冷启动续播 / 断点恢复：从上次听到的位置接着放。
       *
       * 真机事故（2026-10-22）复盘 —— 这段逻辑改过三版：
       *
       * v1：拿到 resume 就立刻 `a.currentTime = resume.seconds`。
       *     元数据没就绪时这个赋值会被浏览器吃掉，续播静默失效。
       * v2：挂到 `a.oncanplay` 上再 seek。看起来对了，但仍会卡死：
       *     实测 currentTime=133 而 buffered=[0,4]，播放头落在没有数据的
       *     区域，浏览器只能无限等缓冲，`paused` 又变回 true，用户点播放键
       *     也没反应。原因是 oncanplay 只派发一次，seek 后要重新缓冲，
       *     如果流没跟上就再没人复查；而且 a.play() 是在 seek 之前调用的、
       *     早已 resolve，seek 完成后没人再推一把。
       * v3（当前）：把决策抽成纯函数 decideResumeAction（src/lib/mediaSeek.ts），
       *     按「缓冲是否覆盖目标 / 是否已 seek 过」决定 seek、直接播还是重载，
       *     并在 seek 之后**显式重新 play()**，让浏览器继续拉流。
       *
       * 另外不再覆盖 `a.oncanplay`：改成 addEventListener 的一次性监听，
       * 避免把 ensureAudio 里那个负责清除 reconnectRef 的处理器顶掉。
       */
      a.src = playable;
      a.load();

      if (resumeAt > 0) {
        /* seek 必须在「有元数据之后」执行，否则会被浏览器吞掉。
         * 用 once 监听而不是赋值 oncanplay：既不覆盖既有处理器，
         * 也保证只跑一次。 */
        let seekIssued = false;
        const applyResume = () => {
          const decision = decideResumeAction({
            readyState: a.readyState,
            currentTime: a.currentTime,
            target: resumeAt,
            buffered: readBufferedRanges(a.buffered),
            seekIssued,
          });
          switch (decision.action) {
            case "wait":
              // 数据还没到，等下一次 canplay/loadeddata 再判断
              return;
            case "play":
              void a.play().catch(() => {});
              return;
            case "seek":
              try {
                a.currentTime = resumeAt;
                setCurrentTime(resumeAt);
              } catch {
                /* 极端情况会被重置为 0，不影响继续播放 */
              }
              void a.play().catch(() => {});
              return;
            case "seek-then-replay":
              seekIssued = true;
              try {
                a.currentTime = resumeAt;
                setCurrentTime(resumeAt);
              } catch {
                /* 同上 */
              }
              /* ★ 关键：seek 之后必须重新起播。
               * 浏览器在 seek 到未缓冲区域时会进入缓冲等待态，
               * 之前那次 play() 的 Promise 早已 resolve，不会自己恢复。 */
              void a.play().catch(() => {});
              return;
            case "reload":
              /* seek 被吞掉了：重载一次再定位，避免永远卡在等待态。
               * 重载后 readyState 回落到 0，下一次 canplay 会重新走 applyResume，
               * 因此这里只需重新设源并起播。 */
              seekIssued = false;
              try {
                a.src = playable;
                a.load();
              } catch {
                /* load 抛错说明流不可用，交给既有 error 容灾链路 */
              }
              void a.play().catch(() => {});
              return;
          }
        };
        // canplay 可能已派发过（缓存命中时同步就绪），因此两种时机都挂
        a.addEventListener("loadedmetadata", applyResume, { once: true });
        a.addEventListener("canplay", applyResume, { once: true });
        // 缓存命中/本地已就绪：立即尝试一次，不必等事件
        applyResume();
      }

      void a.play().catch((e: unknown) => {
        setIsPlaying(false);
        if (e instanceof Error && e.name === "NotAllowedError") {
          depsRef.current.notify("info", MESSAGE.autoplayBlocked);
        } else if (e instanceof Error && e.name !== "AbortError") {
          // AbortError 是 load()/切歌主动打断 play 请求的产物，不是真实故障，保持静默
          depsRef.current.notify("info", `播放中断：${e.message}`);
        }
      });
    },
    // 备注：这里顺带声明了 setCurrentTime / infoRef / reconnectRef 等闭包用到的稳定引用：
    // setState 与 ref 都是稳定标识，无需进依赖数组。
    [ensureAudio]
  );

  useEffect(() => {
    nativeRecoverRef.current = async () => {
      const next = candidatesRef.current.shift();
      const raw = rawRef.current;
      if (next) {
        try {
          await NativeAudio.load({
            url: next,
            title: infoRef.current?.name || "Music Holo",
            artist: infoRef.current?.artist || "",
            artwork: raw?.picUrl || "",
            key: raw ? trackKey(raw.platformId, raw.id) : undefined,
          });
          await NativeAudio.play();
          triedRef.current.add(next);
          setIsPlaying(true);
          setRecoveryState("idle");
          depsRef.current.notify("info", "已自动切换备用音源");
          return;
        } catch {
          return nativeRecoverRef.current();
        }
      }
      setRecoveryState("failed");
      depsRef.current.notify("err", "备用音源均不可用");
    };
    return () => { nativeRecoverRef.current = async () => {}; };
  }, []);

  /* ---------------- 歌词 ---------------- */
  const loadLyrics = useCallback(async (info: MusicInfo, sourceId: number | null) => {
    const requestId = ++lyricRequestRef.current;
    setLyricLoadState("loading");
    setLyricSource(null);
    try {
      const res = await catalogService.lyric(info, sourceId);
      const current = infoRef.current;
      if (
        requestId !== lyricRequestRef.current ||
        current?.id !== info.id ||
        current?.platform !== info.platform
      ) return; // 已切歌或已发起新请求，丢弃过期响应

      const nextLyrics = res.ok
        ? attachCharTimings(mergeLyrics(res.data.lyric, res.data.tlyric), res.data.yrc)
        : [];
      setLyrics(nextLyrics);
      setLyricSource(res.ok ? (res.data.source ?? null) : null);
      setLyricLoadState(!res.ok ? "error" : nextLyrics.length ? "ready" : "empty");
    } catch {
      const current = infoRef.current;
      if (
        requestId !== lyricRequestRef.current ||
        current?.id !== info.id ||
        current?.platform !== info.platform
      ) return;
      setLyrics([]);
      setLyricSource(null);
      setLyricLoadState("error");
    }
  }, []);

  /* ---------------- 预解析下一批（移动端后台连播） ---------------- */
  const preResolveNextTrack = useCallback(() => {
    if (!isAppRuntime || !infoRef.current) return;
    const token = ++prefetchTokenRef.current;
    const readSnapshot = (): NativePrefetchSnapshot => {
      const d = depsRef.current;
      const cur = infoRef.current;
      return {
        queue: queueRef.current,
        currentKey: cur ? trackKey(cur.platform, cur.id) : "",
        mode: modeRef.current,
        autoContinue: d.shouldAutoContinue?.() !== false,
        depth: nativePrefetchDepth(document.visibilityState),
        quality: qualityRef.current,
        strategy: d.getStrategy(),
        sourceId: d.getSourceId(),
        publicFallback: d.getPublicFallback(),
      };
    };
    const snapshot = readSnapshot();
    void runNativePrefetch(snapshot, {
      current: readSnapshot,
      cancelled: () => prefetchTokenRef.current !== token,
      resolve: async (raw, state) => {
        const info = toMusicInfo(raw);
        const cacheKey = `${info.platform}:${info.id}:${state.quality}:${state.strategy}:${state.sourceId ?? "auto"}`;
        const cached = RESOLVE_CACHE.get(cacheKey);
        let data = cached && cached.expires > Date.now() ? cached.data : null;
        if (!data) {
          const res = await resolveService.resolve({
            musicInfo: info,
            sourceId: state.strategy === "single" ? state.sourceId : null,
            sourceMode: state.strategy,
            quality: state.quality as QualityKey,
            publicFallback: state.publicFallback,
          });
          if (!res.ok || !res.data) return null;
          data = res.data;
          RESOLVE_CACHE.set(cacheKey, { expires: Date.now() + 600_000, data });
        }
        return { key: trackKey(raw.platformId, raw.id), url: toPlayable(data.url), title: info.name, artist: info.artist, artwork: raw.picUrl || "" };
      },
      similar: (raw, limit) => depsRef.current.getSimilarTracks?.(toMusicInfo(raw), limit) ?? Promise.resolve([]),
      commit: async (items, additions) => {
        // No await between the final snapshot check and publishing keys for advanced events.
        if (additions.length) {
          const next = [...queueRef.current, ...additions];
          queueRef.current = next;
          setQueueState(next);
          appLocalStore.setQueue(next);
        }
        await NativeAudio.setNextItems({ items, expectedKey: snapshot.currentKey });
      },
      report: ({ reason, count }) => {
        if (reason === "applied") console.info(`[native-prefetch] queued=${count}`);
        else console.warn(`[native-prefetch] ${reason}`);
      },
    });
  }, []);

  /**
   * 接管「原生已经自己切到下一首」的状态。
   *
   * 后台时原生拿着预置的下一首播完就直接装了下一首（不依赖 WebView），
   * 网页恢复执行后只做状态对齐：换曲目、刷歌词、继续预解析下一首，
   * 绝不再次调用 load（那会把原生刚起播的流打断）。
   */
  const adoptNativeTrack = useCallback(
    (raw: RawPlatformTrack, url?: string) => {
      const info = toMusicInfo(raw);
      // 旧曲目的异步解析/歌词结果一律作废
      tokenRef.current += 1;
      rawRef.current = raw;
      infoRef.current = info;
      setCurrentTrack(info);
      // url 已由原生装载；置空时 toggle() 会重新解析，是安全兜底
      setResolved(url ? { url, engine: "native" } : null);
      setIsResolving(false);
      setFailure(null);
      setLyrics([]);
      setCurrentTime(0);
      setDuration(info.duration);
      void loadLyrics(info, depsRef.current.getSourceId());
      startWebAudioKeepAlive();
      preResolveNextTrack();
    },
    [loadLyrics, preResolveNextTrack, startWebAudioKeepAlive]
  );

  useEffect(() => {
    adoptNativeTrackRef.current = adoptNativeTrack;
    preResolveNextRef.current = preResolveNextTrack;
  }, [adoptNativeTrack, preResolveNextTrack]);

  /* ---------------- 核心：选曲并播放 ---------------- */
  const play = useCallback(
    async (raw: RawPlatformTrack, opts: { addToQueue?: boolean; resumeAt?: number } = {}) => {
      const token = ++tokenRef.current;
      let info = toMusicInfo(raw);
      const d = depsRef.current;

      // 冷启动续播：只有在调用方显式要求时才拉起进度，普通点播一律从头
      pendingResumeRef = opts.resumeAt && opts.resumeAt > 0 ? { seconds: opts.resumeAt } : null;
      // 续播位置已经通过本次调用交出去，避免残留到下一次点播
      resumeSecondsRef.current = 0;

      rawRef.current = raw;
      infoRef.current = info;
      setCurrentTrack(info);
      setResolved(null);
      setFailure(null);
      setLyrics([]);
      setIsResolving(true);
      setCurrentTime(0);
      setDuration(info.duration);

      if (opts.addToQueue !== false) {
        setQueue((prev) => {
          const next = prev.some((t) => t.id === raw.id && t.platformId === raw.platformId) ? prev : [...prev, raw];
          if (isAppRuntime) appLocalStore.setQueue(next);
          return next;
        });
      }

      const sourceId = d.getSourceId();
      void loadLyrics(info, sourceId);
      // 播放历史改由 markPlayed（音频进度越过 1s）触发，避免把预解析/失败重试计入历史

      // 保活必须在「用户手势同一次调用栈」内启动：此时 play() 还没被 await 打断，
      // 仍处于手势窗口内，静音音频可以合法自动播放；一旦 await 过就会丢窗口。
      if (keepAliveEnabledRef.current) startKeepAliveRef.current();

      /**
       * 元数据补全。
       *
       * 缺时长会让「体积↔时长」防错播校验静默跳过，缺歌手会让跨平台换源的
       * 一票否决失效 —— 两者都是「解析能过但可能播错」的隐患。
       * 只在确有缺失时回查一次（网易云有 song/detail），只补空字段。
       * 放在保活启动之后：保活必须在用户手势的调用栈内完成。
       */
      if (!auditTrack(raw).ok) {
        const ensured = await ensurePlayableTrack(raw);
        if (ensured.track !== raw) {
          raw = ensured.track;
          info = toMusicInfo(raw);
          rawRef.current = raw;
          infoRef.current = info;
          setCurrentTrack(info);
          setDuration(info.duration);
        }
        if (token !== tokenRef.current) return;
      }

      const strategy = d.getStrategy();
      const cacheKey=`${info.platform}:${info.id}:${qualityRef.current}:${strategy}:${sourceId??"auto"}`;
      const cached=RESOLVE_CACHE.get(cacheKey);
      const res = cached&&cached.expires>Date.now()
        ? {ok:true as const,data:cached.data}
        : await resolveService.resolve({
            musicInfo: info,
            sourceId: strategy === "single" ? sourceId : null,
            sourceMode: strategy,
            quality: qualityRef.current,
            publicFallback: d.getPublicFallback(),
          });
      if(res.ok&&res.data) RESOLVE_CACHE.set(cacheKey,{expires:Date.now()+300_000,data:res.data});

      if (token !== tokenRef.current) return; // 已切歌
      setIsResolving(false);

      const key = trackKey(raw.platformId, raw.id);
      if (!res.ok || !res.data) {
        // 重试也失败：清掉标记，避免下一次普通播放误报「已重新解析」
        retryingRef.current = false;
        setResolved(null);
        const err = res.error ?? toAppError("解析失败");
        setFailure(err);
        // 同时留一份不会被跳歌清掉的记录，供「一键诊断」随时打开
        setLastFailure({ ...err, trackLabel: `${info.name} - ${info.artist}` });
        setIsPlaying(false);
        const reason = res.error?.title ?? "解析失败";
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        const kind = classifyFailure(res.error, { offline });
        if (shouldAutoSkip(kind)) {
          setFailedKeys((prev) => new Set(prev).add(key));
          d.notify("err", reason);
          // 解析失败的歌曲自动跳过，不再让用户手动一首首点
          autoSkipOnFailure(info, reason);
        } else {
          // 全局故障：不是这首歌的问题，连跳只会让整队列空转。
          // 停在当前曲目，保留可重试的失败态。
          autoSkipRef.current = 0;
          d.notify("err", globalFailureMessage(kind));
        }
        return;
      }

      setResolved(res.data);
      // 成功播放即清除上一次失败记录（避免用户看到过时的诊断入口）
      setLastFailure(null);
      // 若是「重试」触发的这次播放，给一句正反馈
      if (retryingRef.current) {
        retryingRef.current = false;
        d.notify("ok", `已重新解析并播放《${info.name}》`);
      }
      setFailedKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      if (res.data.engine === "cross-platform" && res.data.substitute) {
        d.notify(
          "info",
          MESSAGE.crossPlatform(
            PLATFORM_MAP[raw.platformId]?.short ?? raw.platformId,
            res.data.substitute.name
          )
        );
      }
      playUrl(res.data.url, res.data.candidates);

      // 后台无缝连播关键优化：预解析队列下一首并存入高速缓存
      // 当当前歌曲播放完毕 (onended) 或切歌时，下一首可直接 0ms 瞬间秒播，
      // 彻底消除移动端因后台异步等待过长导致被系统杀掉播放会话的问题！
      preResolveNextTrack();
    },
    [loadLyrics, playUrl, autoSkipOnFailure, preResolveNextTrack, setQueue]
  );

  /* ---------------- 传输控制 ---------------- */
  /**
   * 重试当前曲目。
   *
   * 失败后用户的第一诉求是「再试一次」，而不是先看诊断面板。
   * 这里清掉该曲目的解析缓存（否则会命中原失败链路的结果），
   * 再重新走一遍解析。
   */
  const retryCurrent = useCallback(() => {
    const raw = rawRef.current;
    if (!raw) return;
    // 清掉所有音质/策略维度的缓存条目，确保真正重新解析
    for (const key of [...RESOLVE_CACHE.keys()]) {
      if (key.startsWith(`${raw.platformId}:${raw.id}:`)) RESOLVE_CACHE.delete(key);
    }
    setFailure(null);
    // 标记这是「重试」：成功后要给出正反馈，否则用户不知道刚才那次有没有生效
    retryingRef.current = true;
    void play(raw, { addToQueue: false });
  }, [play]);

  const toggle = useCallback(() => {
    if (isAppRuntime) {
      // 冷启动恢复只还原了曲目，原生 ExoPlayer 尚未 load；首次点击播放必须重新解析并装载。
      if (!resolvedRef.current && rawRef.current) {
        const at = resumeSecondsRef.current;
        resumeSecondsRef.current = 0;
        void play(rawRef.current, { addToQueue: false, resumeAt: at > 0 ? at : undefined });
        return;
      }
      void NativeAudio.getState().then((state) => state.playing ? NativeAudio.pause() : NativeAudio.play()).catch(() => {});
      return;
    }
    const a = audioRef.current;
    if (!a || !a.src) {
      if (rawRef.current) void play(rawRef.current, { addToQueue: false });
      return;
    }
    if (a.paused) {
      // 后台/锁屏恢复播放时，保活会话可能已被系统收回，这里补一次再起播
      if (keepAliveEnabledRef.current) startKeepAliveRef.current();
      void a.play().catch(() => {});
    } else {
      a.pause();
    }
  }, [play]);

  /**
   * 与原生对齐播放状态（不操作音频）
   * ------------------------------------------------------------------
   * 背景（2026-11-05 真机事故）：通知栏 / 锁屏的播放键由**原生**直接
   * 控制 ExoPlayer（后台时网页 JS 被冻结，只能原生直控才有效）。
   * 网页收到这条命令后**不能再操作音频** —— 否则原生已经暂停、网页又
   * toggle 一次，两边对着干，状态错乱。
   *
   * 网页该做的只是把界面状态对齐原生：向原生问一次真实状态，再更新
   * 自己的 isPlaying / currentTime。原生随后也会通过 progress 事件推
   * 真实状态过来，两边自然收敛。
   */
  const syncNativePlayingState = useCallback(async () => {
    if (!isAppRuntime) return;
    try {
      const state = await NativeAudio.getState();
      const playing = state?.playing;
      if (typeof playing === "boolean") {
        setIsPlaying((prev) => (prev === playing ? prev : playing));
      }
      const position = state?.position;
      if (typeof position === "number" && position >= 0) {
        const sec = position / 1000;
        setCurrentTime((prev) => (Math.floor(prev) === Math.floor(sec) ? prev : sec));
      }
    } catch {
      /* 原生不可达时保持现状：progress 事件会继续纠正 */
    }
  }, []);

  /**
   * 冷启动续播（对外动作）
   * ------------------------------------------------------------------
   * 由 page.tsx 在「上一次会话还留着队列」时自动调用：直接从上次那首、
   * 那个进度接着放，做到「像网易云一样打开继续听」。
   *
   * 位置来源优先用播放心跳：进度快照只在页面隐藏 / 暂停时写一次，
   * 原生自动切到下一首之后它与真实曲目就对不上了（见 resolveResumeSeconds）。
   *
   * 浏览器要求用户手势才能出声，所以网页端只准备到「按一下播放就续上」；
   * App 内走原生 ExoPlayer，没有这个限制，但普通冷启动同样保持「按一下再播」，
   * 只有渲染进程死亡触发的重建才自动续播（用户当时本来就在听）。
   */
  const resumeLastSession = useCallback(
    async (opts: { autoPlay?: boolean } = {}) => {
      const raw = rawRef.current;
      if (!raw) return;
      if (resolvedRef.current || isResolving) return; // 已经在放/正在解析，不打扰
      const name = toMusicInfo(raw).name;
      const at = resolveResumeSeconds(
        name,
        raw.duration ?? 0,
        loadPlaybackHeartbeat(),
        loadPlaybackProgress(name)
      );
      if (at <= 0) return;
      depsRef.current.notify("info", `已恢复上次播放：${name}，接着听`);
      if (!isAppRuntime) {
        void play(raw, { addToQueue: false, resumeAt: at });
        // 恢复只是「准备好」，立刻暂停：用户按播放键即可从这个位置出声
        globalThis.setTimeout(() => {
          const a = audioRef.current;
          if (a && !a.paused) {
            a.pause();
            setIsPlaying(false);
          }
        }, 1500);
        return;
      }

      let recovered = false;
      try {
        recovered = Boolean((await NativeAudio.consumeRendererRecovery()).recovered);
      } catch {
        /* 原生不可达时按普通冷启动处理 */
      }
      if (opts.autoPlay || recovered) {
        void play(raw, { addToQueue: false, resumeAt: at });
        return;
      }
      // 普通冷启动：先记下位置，用户按播放键时由 toggle 带进原生装载链路
      resumeSecondsRef.current = at;
    },
    [play, isResolving]
  );

  useEffect(() => {
    toggleRef.current = toggle;
    resumeRef.current = resumeLastSession;
  }, [toggle, resumeLastSession]);

  const step = useCallback(
    (dir: 1 | -1) => {
      // 心动模式：根据用户品味优先抽取心动/风格匹配曲目
      if (modeRef.current === "heartbeat" && depsRef.current.getHeartbeatTrack) {
        const hbTrack = depsRef.current.getHeartbeatTrack();
        if (hbTrack) {
          void play(hbTrack, { addToQueue: true });
          return;
        }
      }

      const list = queueRef.current.length ? queueRef.current : depsRef.current.getFallbackList();
      if (!list.length) return;
      const cur = infoRef.current;
      const idx = cur ? list.findIndex((t) => t.id === cur.id && t.platformId === cur.platform) : -1;

      /*
       * 自动续播：订单模式播到队列最后一首时，先异步抓 3 首相似曲目接上，
       * 而不是立刻循环回第一首。抓取失败 / 无新曲目时回落为原顺序循环，
       * 保证"续播是增强，不改变基本播放语义"。
       */
      if (
        dir === 1 &&
        modeRef.current === "order" &&
        idx >= 0 &&
        idx === list.length - 1 &&
        cur &&
        depsRef.current.getSimilarTracks &&
        depsRef.current.shouldAutoContinue?.() !== false
      ) {
        const seed = cur;
        void (async () => {
          const similar = await depsRef.current.getSimilarTracks!(seed).catch(() => []);
          // 抓取期间用户可能已切歌或改播放模式，本次续播结果直接作废
          const now = infoRef.current;
          if (!now || now.id !== seed.id || now.platform !== seed.platform) return;
          if (modeRef.current !== "order") return;
          const fresh = pickFreshTracks(similar, queueRef.current);
          if (fresh.length) {
            const nextQueue = [...queueRef.current, ...fresh];
            setQueue(nextQueue);
            if (isAppRuntime) appLocalStore.setQueue(nextQueue);
            void play(fresh[0], { addToQueue: false });
          } else {
            void play(list[0], { addToQueue: false });
          }
        })();
        return;
      }

      let next: number;
      if (modeRef.current === "shuffle" && list.length > 1) {
        do next = Math.floor(Math.random() * list.length);
        while (next === idx);
      } else if (idx < 0) {
        next = dir > 0 ? 0 : list.length - 1;
      } else {
        next = (idx + dir + list.length) % list.length;
      }
      void play(list[next], { addToQueue: false });
    },
    [play, setQueue]
  );

  useEffect(() => {
    stepRef.current = step;
    playRef.current = play;
  }, [step, play]);

  useEffect(() => {
    endedRef.current = () => {
      if (modeRef.current === "single") {
        /*
         * 单曲循环：回到开头重放。
         * App 内没有 <audio> 元素，必须走原生 seek + play，
         * 否则这里会静默 return，表现为「单曲循环放完就停」。
         */
        if (isAppRuntime) {
          setCurrentTime(0);
          void NativeAudio.seek({ position: 0 })
            .then(() => NativeAudio.play())
            .catch(() => {});
          return;
        }
        const a = audioRef.current;
        if (a) {
          a.currentTime = 0;
          void a.play().catch(() => {});
        }
        return;
      }
      step(1);
    };
  }, [step]);

  const seek = useCallback((t: number) => {
    const target = Math.max(0, t);
    /**
     * 原生运行时的播放交给 Media3，WebView 里根本没有 <audio> 元素，
     * audioRef.current 恒为空。原实现在这里直接 return，导致 App 内
     * 拖拽进度条和点击进度条完全不能定位（真机 2026-10-31 实测：
     * 拖拽指示能跟手到 134 秒，松手却回落到 4 秒）。
     * 必须把定位请求转发给原生播放器。
     */
    if (isAppRuntime) {
      /**
       * 乐观更新 UI，原生 seek 失败时回滚到真实位置。
       *
       * 旧实现把 catch 静默吞掉：UI 已经跳到目标秒数，声音却还停在原处。
       * 在歌词页尤其致命 —— 点某句歌词后高亮会先跳过去，随后又被
       * activeIndex 的跟随逻辑拽回来，用户看到的是「点了没反应」，
       * 且没有任何提示可查。这里改为失败即回滚 + 明确提示。
       */
      const previous = currentTimeRef.current;
      setCurrentTime(target);
      void NativeAudio.seek({ position: Math.round(target * 1000) }).catch(() => {
        setCurrentTime(previous);
        currentTimeRef.current = previous;
        depsRef.current.notify("err", "定位失败，请重试或检查播放状态");
      });
      return;
    }
    const a = audioRef.current;
    if (!a || !a.src) {
      // 没有可定位的音频源时给出提示，避免「点了歌词没反应」且无从判断原因
      depsRef.current.notify("err", "当前没有可定位的播放源");
      return;
    }
    a.currentTime = target;
    setCurrentTime(target);
  }, []);

  const changePlaybackRate = useCallback((r: number) => {
    playbackRateRef.current = r;
    setPlaybackRate(r);
    if (audioRef.current) audioRef.current.playbackRate = r;
    // App 内音频走原生 Media3：网页元素不存在，必须显式同步，否则按钮只改数值不改实际播放
    void NativeAudio.setPlaybackRate({ rate: r }).catch(() => {});
    saveSettings({ playbackRate: r });
  }, []);

  const changeVolume = useCallback((v: number) => {
    volumeRef.current = v;
    setVolume(v);
    if (audioRef.current) audioRef.current.volume = v;
    void NativeAudio.setVolume({ volume: v }).catch(() => {});
    saveSettings({ volume: v });
  }, []);

  /**
   * 应用一个音质档位。
   *
   * byUser 为 true 表示用户在音质菜单里手动选择 —— 这会关闭自动选档，
   * 因为明确的用户意愿优先于自动优化；自动策略触发时传 false。
   */
  const applyQuality = useCallback(
    (q: QualityKey, byUser: boolean, reason?: string) => {
      setQuality(q);
      qualityRef.current = q;
      saveSettings(byUser ? { quality: q, autoQuality: false } : { quality: q });
      if (rawRef.current && (audioRef.current?.src || failure)) {
        depsRef.current.notify("info", reason || MESSAGE.qualityChanging(q));
        void play(rawRef.current, { addToQueue: false });
      }
    },
    [failure, play]
  );

  const changeQuality = useCallback(
    (q: QualityKey) => applyQuality(q, true),
    [applyQuality]
  );

  /** 自动策略触发的切换：不关闭自动开关，并带上网络理由文案 */
  const changeQualityAuto = useCallback(
    (q: QualityKey, reason?: string) => applyQuality(q, false, reason),
    [applyQuality]
  );

  /**
   * 按网络类型自动选档。
   *
   * 只在用户没有手动锁定音质时生效，且仅当目标档位真的变化才切换 ——
   * 切换会打断正在播放的流，频繁抖动比音质略低难受得多。
   */
  useEffect(() => {
    const evaluate = () => {
      const settings = loadSettings();
      if (!autoQualityApplies(settings.autoQuality !== false, false)) return;
      const net = readNetworkState();
      const decision = decideQuality({
        kind: net.kind,
        generation: net.generation,
        saveData: net.saveData,
      });
      if (!shouldSwitchQuality(qualityRef.current, decision.quality)) return;
      applyQuality(decision.quality, false, decision.reason);
    };
    evaluate();
    return onNetworkChange(evaluate);
  }, [applyQuality]);

  const cycleMode = useCallback(() => {
    setPlayMode((prev) => {
      const next: PlayMode =
        prev === "order"
          ? "single"
          : prev === "single"
          ? "shuffle"
          : prev === "shuffle"
          ? "heartbeat"
          : "order";
      modeRef.current = next;
      saveSettings({ playMode: next });
      if (next === "heartbeat") {
        depsRef.current.notify("ok", "已切换至心动模式：正在根据你的心动歌曲与风格偏好定制播放");
      }
      return next;
    });
  }, []);

  /** 直接设定播放模式（设置中心用） */
  const setPlayModeDirect = useCallback((m: PlayMode) => {
    modeRef.current = m;
    setPlayMode(m);
    saveSettings({ playMode: m });
  }, []);

  /**
   * 系统媒体控件歌词的刷新节流（毫秒）
   * ------------------------------------------------------------------
   * 逐字歌词每秒会触发十几次状态更新，若每次都重写 MediaSession.metadata，
   * 移动端通知栏会不停闪烁重绘。200ms 的节流肉眼已足够连贯，且明显更省电。
   */
  const MEDIA_META_THROTTLE_MS = 200;

  /* ---------------- 系统媒体控件（锁屏 / 通知栏 / 耳机线控） ---------------- */
  /**
   * 移动端「锁屏与后台」体验的骨架：
   * - metadata.artist 用作「当前歌词」显示位，锁屏/通知栏即可看到逐句滚动歌词
   * - 注册 play/pause/prev/next/seekto 后，系统媒体通知上的按钮才有反应
   * - setPositionState 让锁屏出现进度条（部分系统还支持拖动）
   * 这些都由系统接管，页面被冻结也不影响显示，是移动端最可靠的歌词通道。
   */
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const t = currentTrack;
    const meta = depsRef.current.getMediaLyric();
    const second = meta.current || t?.artist || "";
    /**
     * 元数据只在「显示文本」真的变化时重建。
     * 旧实现每次 currentTime 变化（每秒）都会重跑：new MediaMetadata +
     * setPositionState + 7 个 action handler 全部注销再注册 ——
     * 后台/熄屏时这些全是重复工作，也是渲染进程持续耗电的一环。
     */
    if (t) {
      const metaKey = `${t.name}|${second}|${meta.lines >= 2 && meta.next ? meta.next : ""}|${t.album}|${t.picUrl}`;
      const now = Date.now();
      if (
        metaKey !== lastMediaMetaKeyRef.current &&
        now - lastMediaMetaAtRef.current >= MEDIA_META_THROTTLE_MS
      ) {
        lastMediaMetaKeyRef.current = metaKey;
        lastMediaMetaAtRef.current = now;
        ms.metadata = new MediaMetadata({
          title: t.name,
          artist: meta.lines >= 2 && meta.next ? `${second}\n${meta.next}` : second,
          album: t.album ? `${t.artist} · ${t.album}` : t.artist,
          artwork: t.picUrl
            ? [{ src: t.picUrl, sizes: "300x300", type: "image/jpeg" }]
            : [{ src: "/icon.svg", sizes: "512x512", type: "image/svg+xml" }],
        });
      }
    }
    const nextState: MediaSessionPlaybackState = isPlaying ? "playing" : "paused";
    if (nextState !== lastMediaPlaybackStateRef.current) {
      lastMediaPlaybackStateRef.current = nextState;
      ms.playbackState = nextState;
    }
    if (t && durationRef.current > 0 && typeof ms.setPositionState === "function") {
      const posSec = Math.floor(currentTimeRef.current);
      if (posSec !== lastMediaPositionSecRef.current) {
        lastMediaPositionSecRef.current = posSec;
        // 进度条：参数越界会抛异常，故整体吞掉（失败只影响进度条，不影响播放）
        try {
          ms.setPositionState({
            duration: durationRef.current,
            position: Math.min(currentTimeRef.current, durationRef.current),
            playbackRate: playbackRateRef.current,
          });
        } catch {
          /* 忽略 */
        }
      }
    }
    // currentTime 变化时刷新媒体控件文本，实现逐句锁屏歌词（内部按文本去重）
  }, [currentTrack, isPlaying, currentTime]);

  /**
   * 媒体键处理只注册一次。
   * 这些 handler 全部通过 ref 读取最新状态，不需要跟随每秒的进度重建；
   * 旧实现把注册与进度刷新放在同一个 effect 里，等于每秒注销/重挂 7 个
   * action handler，属于无意义 IPC。
   */
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const safe = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* 浏览器不支持该 action */
      }
    };
    safe("play", () => toggleRef.current());
    safe("pause", () => toggleRef.current());
    safe("previoustrack", () => stepRef.current(-1));
    safe("nexttrack", () => stepRef.current(1));
    safe("seekto", (d) => typeof d.seekTime === "number" && seek(d.seekTime));
    safe("seekbackward", (d) => seek(Math.max(0, currentTimeRef.current - (d.seekOffset ?? 10))));
    safe("seekforward", (d) =>
      seek(Math.min(durationRef.current, currentTimeRef.current + (d.seekOffset ?? 10)))
    );
    return () => {
      (
        [
          "play",
          "pause",
          "previoustrack",
          "nexttrack",
          "seekto",
          "seekbackward",
          "seekforward",
        ] as MediaSessionAction[]
      ).forEach((a) => safe(a, null));
    };
  }, [seek]);

  useEffect(() => () => audioRef.current?.pause(), []);

  /**
   * 冷启动续播：把「当前进度」在离开页面的瞬间记下来
   * ------------------------------------------------------------------
   * 只在这三个时机写 localStorage（而不是每 250ms 写一次）：
   *  - 页面被隐藏（切后台 / 锁屏 / 切系统任务）
   *  - 页面即将卸载（关闭 App / 关闭标签页）
   *  - 音频暂停（用户主动暂停）
   * 写的是 <10 秒不记、距结尾不足 8 秒不记（见 settings.ts 的判据）。
   */
  useEffect(() => {
    const snapshot = () => {
      const t = infoRef.current;
      if (!t) return;
      savePlaybackProgress(t.name, currentTimeRef.current, durationRef.current);
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") snapshot();
    };
    const onPause = () => snapshot();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", snapshot);
    const a = audioRef.current;
    a?.addEventListener("pause", onPause);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", snapshot);
      a?.removeEventListener("pause", onPause);
    };
  }, []);

  /**
   * 一键去重：同一 (平台, 原生 ID) 只保留首次出现的曲目。
   * 返回移除数量，调用方据此提示（0 = 本来就没有重复）。
   * 去重后立即落库（App 本地队列），避免刷新又冒出来。
   */
  const dedupeQueue = useCallback(() => {
    const { list: next, removed } = dedupeQueueTracks(queue);
    if (removed > 0) {
      setQueue(next);
      if (isAppRuntime) appLocalStore.setQueue(next);
    }
    return removed;
  }, [queue, setQueue]);

  const retryLyrics = useCallback(() => {
    const info = infoRef.current;
    if (!info) return;
    void loadLyrics(info, depsRef.current.getSourceId());
  }, [loadLyrics]);

  return {
    // 状态
    currentTrack,
    currentRaw: rawRef,
    resolved,
    isPlaying,
    isResolving,
    currentTime,
    duration,
    volume,
    playbackRate,
    playMode,
    quality,
    queue,
    lyrics,
    lyricLoadState,
    retryLyrics,
    /** 歌词来源（"qq" / "kugou" / "netease-lookup" 表示跨平台取词） */
    lyricSource,
    failure,
    /** 最近一次失败（跳歌后仍保留，供「一键诊断」随时查看） */
    lastFailure,
    /** 重试当前曲目（清解析缓存后重新解析） */
    retryCurrent,
    recoveryState,
    failedKeys,
    audioRef,
    keepAliveReady,
    // 冷启动续播：调用后会把上次曲目与进度准备好，用户按播放即续上
    resumeLastSession,
    // 操作
    play,
    toggle,
    syncNativePlayingState,
    step,
    seek,
    changeVolume,
    changeQuality,
    changeQualityAuto,
    cycleMode,
    setPlayMode: setPlayModeDirect,
    changePlaybackRate,
    setQueue,
    dedupeQueue,
    setAudioSinkId: async (deviceId: string) => {
      const el = audioRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
      if (el && typeof el.setSinkId === "function") {
        try {
          await el.setSinkId(deviceId);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    },
    // 恢复会话用（同时拉取对应歌词，保证悬浮窗与全屏歌词就绪）
    restoreTrack: (raw: RawPlatformTrack) => {
      const info = toMusicInfo(raw);
      resolvedRef.current = null;
      setResolved(null);
      setFailure(null);
      setRecoveryState("idle");
      rawRef.current = raw;
      infoRef.current = info;
      setCurrentTrack(info);
      setDuration(info.duration);
      setIsResolving(false);
      void loadLyrics(info, depsRef.current.getSourceId());
    },
    applySettings: (s: { volume: number; playMode: PlayMode; quality: QualityKey; playbackRate?: number }) => {
      volumeRef.current = s.volume;
      void NativeAudio.setVolume({ volume: s.volume }).catch(() => {});
      modeRef.current = s.playMode;
      qualityRef.current = s.quality;
      playbackRateRef.current = s.playbackRate ?? 1;
      void NativeAudio.setPlaybackRate({ rate: s.playbackRate ?? 1 }).catch(() => {});
      setVolume(s.volume);
      setPlaybackRate(s.playbackRate ?? 1);
      setPlayMode(s.playMode);
      setQuality(s.quality);
    },
    dismissFailure: () => setFailure(null),
  };
}
