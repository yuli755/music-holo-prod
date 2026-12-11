"use client";

import { useEffect, useRef, useState } from "react";
import { loadServerUrlOverride } from "@/lib/settings";
import { buildMediaPayload, decideMediaSync, shouldSkipPositionSync } from "@/lib/mediaSync";
import { buildPiPParams, decidePiP, type PiPDecision } from "@/lib/pipDecision";

/**
 * 移动端原生后台保活桥（Android）
 * ==================================================================
 * 为什么需要它
 * ------------------------------------------------------------------
 * 网页 / PWA 在安卓上退到后台后会被系统**冻结**：定时器停摆、网络被掐、
 * 音频被挂起。这是浏览器的身份限制，网页层面无论怎么写都绕不过去，
 * 所以「返回桌面就暂停」「锁屏就暂停」在 PWA 上是必然的。
 *
 * 原生应用不一样：安卓给音乐播放器留了一条合法通道叫**前台服务**
 * （Foreground Service）——只要挂一条常驻通知并声明 mediaPlayback 类型，
 * 系统就不会冻结这个 App。网易云 / QQ 音乐走的都是这条机制。
 *
 * 本 Hook 就负责把「正在播什么、播没播」同步给 APK 里的
 * BackgroundAudioService，让那条常驻通知带上正确的歌名 / 歌手 / 封面，
 * 并在切歌、暂停时实时更新。
 *
 * 设计红线（必须遵守）
 * ------------------------------------------------------------------
 * 1. **绝不阻塞播放**：Capacitor 在浏览器 / PWA 里根本不存在，
 *    所有调用都走 fire-and-forget，异常一律吞掉。
 * 2. **不放音乐**：原生侧只建通知、保进程；声音仍由网页的 <audio> 负责。
 *    这样音源解析、直链代理、队列推进等核心业务完全不受影响。
 * 3. **节流**：歌词逐句刷新很频繁，原生通知更新要限流，避免频繁 IPC。
 *    （节流与「状态迁移绕开节流」的判定在 lib/mediaSync 纯函数里，有单元测试）
 */

type NativeBridge = {
  start?: (o: Record<string, unknown>) => Promise<unknown>;
  update?: (o: Record<string, unknown>) => Promise<unknown>;
  stop?: () => Promise<unknown>;
  /** 只读探活：返回 { running: boolean }，绝不重建服务 */
  ping?: () => Promise<{ running?: boolean } | undefined>;
  /** 跨应用悬浮歌词开关 */
  overlay?: (o: Record<string, unknown>) => Promise<{ ok?: boolean; error?: string } | undefined>;
  /** 查询悬浮窗权限 */
  canDrawOverlays?: () => Promise<{ allowed?: boolean } | undefined>;
  /** 跳系统设置页授予「显示在其他应用上层」 */
  requestOverlayPermission?: () => Promise<unknown>;
  /** 注册锁屏 / 耳机按键回调（原生 MediaSession -> 网页） */
  setMediaCallback?: () => Promise<unknown>;
  /** 进入画中画（仅 Android 原生壳） */
  enterPiP?: (o: Record<string, unknown>) => Promise<{ ok?: boolean; error?: string } | undefined>;
  /** 查询当前是否处于画中画 */
  isInPiP?: () => Promise<{ ok?: boolean; inPiP?: boolean } | undefined>;
  /** 查询系统 API 级别（PiP 可用性判定） */
  getApiLevel?: () => Promise<{ ok?: boolean; apiLevel?: number } | undefined>;
  /** Capacitor 插件的事件订阅接口（addListener 由原生注入） */
  addListener?: (
    eventName: string,
    handler: (data: { command?: string }) => void
  ) => Promise<{ remove?: () => void }> | { remove?: () => void };
};

export type NativeOverlayState = {
  /** 是否开启跨应用悬浮歌词 */
  enabled: boolean;
  /** 当前句歌词（空句由原生兜底显示歌名占位） */
  line: string;
  /** 下一句 */
  next: string;
  /** 已解析的十六进制色值 "#RRGGBB"（网页配色表翻译好再传，原生不复制配色表） */
  color: string;
  /** 字号（sp） */
  sizeSp: number;
  /** 是否显示第二行 */
  dual: boolean;
  /** 不透明度 20~100（原生端会再夹一次，越界不会导致窗口消失） */
  alpha?: number;
  /** 背景底衬：0 无底 / 1 半透明黑 / 2 圆角深色胶囊 */
  bg?: 0 | 1 | 2;
  /** 位置锁定：true 时拖动无效、且触摸穿透到下层应用 */
  lock?: boolean;
  /** 小窗播放控制按钮行：true 时底部多一排「上一首/播放暂停/下一首」 */
  controls?: boolean;
  /** 当前是否在播放：决定播放/暂停按钮的图标 */
  playing?: boolean;
  /**
   * 卡拉OK逐字时间轴（对标网易云/QQ桌面歌词的扫色高亮）。
   * 紧凑编码：每字 "起,止"（毫秒，曲目绝对时间），逗号串接，如 "0,240,240,510,..."。
   * 只在换行时随歌词一起推一次 —— 原生拿锚点自走时钟，不产生高频 IPC。
   */
  karaoke?: string;
  /**
   * 锚点取值器：IPC 发送时刻采样「当前音频位置/本地时间/倍速」。
   * 用函数而非字段的理由：锚点必须在推送那一瞬间取才准；
   * 作为渲染产物会把 Date.now() 带进 render（纯函数红线），
   * 每次歌词刷新也带来三个永远对不齐的依赖项。
   */
  karaokeAnchor?: () => { audioMs: number; at: number; rate: number };
};

/**
 * 命令式跳转「显示在其他应用上层」授权页。
 * 设置面板的开关在开启动作后调用：权限缺失 → 用户点确认 → 来这里直达系统页。
 * 非原生环境静默 no-op。
 */
export async function requestNativeOverlayPermission(): Promise<void> {
  const bridge = await getBridge();
  try {
    await bridge?.requestOverlayPermission?.();
  } catch {
    /* 跳不过去就让设置页的文字引导兜底 */
  }
}

/**
 * 跨应用悬浮歌词（仅安卓 App）。
 *
 * 与后台保活不同，这条链路的失败模式完全不同：
 * 悬浮窗权限必须由用户去系统设置页手动授予，无法弹窗申请。
 * 因此开关被打开但权限缺失时，本 Hook 会通过 onNeedPermission 回调
 * 让调用方引导用户授权；歌词推送则搭 BackgroundAudio 同步的顺风车，
 * 只在内容变化时发送，绝不额外制造 IPC。
 */
export function useNativeOverlayLyric(
  state: NativeOverlayState,
  onNeedPermission?: () => void
): void {
  const bridgeRef = useRef<NativeBridge | null>(null);
  /** 上一次成功下发的歌词快照，没变化不重复推 */
  const lastRef = useRef("");
  /** 权限缺失只提醒一次，避免每次歌词刷新都回调刷屏 */
  const permNaggedRef = useRef(false);
  const needPermRef = useRef(onNeedPermission);
  /**
   * 锚点取值器：随渲染更新。
   *
   * ★ 这个 useEffect 的**声明位置**是有意义的，不要挪到下发 effect 之后 ★
   *
   * 曾经把逐字扫色的锚点问题当成"闭包过期"处理，真机日志里 23 次推送
   * anchorMs 全是 0，于是桌面歌词一个字都不点亮。真实机制是：
   * effect 按声明顺序在同一次 commit 里依次执行，而下方下发歌词的 effect
   * 声明靠后。只要**刷新 ref 的 effect 排在它前面**，下发时读到的就一定是
   * 本帧最新的 karaokeAnchor（它闭包里持有本帧的 player.currentTime）。
   *
   * 不能改成渲染期直接 `anchorRef.current = ...`：那会被
   * react-hooks/refs 判为"Cannot access refs during render"，
   * 而且确实违背 React 的并发渲染约定（渲染可能被丢弃重放）。
   */
  const anchorRef = useRef(state.karaokeAnchor);
  useEffect(() => {
    anchorRef.current = state.karaokeAnchor;
  });

  useEffect(() => {
    needPermRef.current = onNeedPermission;
  }, [onNeedPermission]);

  /** 关闭时通知原生收窗；重新打开后允许再次提醒授权 */
  useEffect(() => {
    if (state.enabled) return;
    permNaggedRef.current = false;
    lastRef.current = "";
    void (async () => {
      const b = bridgeRef.current ?? (await getBridge());
      if (!b?.overlay) return;
      bridgeRef.current = b;
      try {
        await b.overlay({ on: false });
      } catch {
        /* 收窗失败无所谓，原生侧窗口跟着服务生命周期自然回收 */
      }
    })();
  }, [state.enabled]);

  useEffect(() => {
    if (!state.enabled) return;
    void (async () => {
      const bridge = bridgeRef.current ?? (await getBridge());
      if (!bridge?.overlay) return;
      bridgeRef.current = bridge;

      /**
       * 歌词推得再勤也不能越过权限这道门：先查权限。
       * canDrawOverlays 在原生是进程内查询（微秒级），无需节流。
       */
      try {
        const perm = await bridge.canDrawOverlays?.();
        if (perm && perm.allowed === false) {
          if (!permNaggedRef.current) {
            permNaggedRef.current = true;
            try {
              needPermRef.current?.();
            } catch {
              /* 引导回调失败与推送无关 */
            }
          }
          return;
        }
      } catch {
        return;
      }

      /**
       * 比对键里必须带上 karaoke：逐字时间轴是**逐行**的，换行时
       * line 会变、karaoke 也会变，两者同源；但纯音乐 / 无逐字数据的行
       * 之间来回切换时，karaoke 会从 "" 变成串再变回 ""，若只比 line
       * 就可能漏推，原生会拿上一行的时间轴去扫新行的字。
       *
       * 刻意仍然**不含 position/currentTime**：锚点只在换行那一次采样，
       * 行内推进由原生自走时钟完成，不产生高频 IPC。
       */
      const payload = `${state.line}|${state.next}|${state.color}|${state.sizeSp}|${state.dual}|${state.alpha}|${state.bg}|${state.lock}|${state.controls}|${state.playing}|${state.karaoke ?? ""}`;
      if (payload === lastRef.current) return;
      lastRef.current = payload;
      try {
        /** 锚点在「发送这一刻」采样：此刻起原生按倍速自走时钟，直到下一次推送 */
        const anchor = anchorRef.current ? anchorRef.current() : null;
        const res = await bridge.overlay({
          on: true,
          line: state.line,
          next: state.next,
          color: state.color,
          sizeSp: state.sizeSp,
          dual: state.dual,
          alpha: state.alpha,
          bg: state.bg,
          lock: state.lock,
          controls: state.controls,
          playing: state.playing,
          // 逐字扫色：资源篮随换行推一次；锚点键名与原生 extras 对齐
          karaoke: state.karaoke ?? "",
          anchorAudioMs: anchor?.audioMs ?? 0,
          anchorAt: anchor?.at ?? Date.now(),
          rate: anchor?.rate ?? 1,
        });
        // 服务端拒绝（多半是刚撤销权限）：标记待引导
        if (res && res.ok === false) {
          lastRef.current = "";
          if (!permNaggedRef.current && res.error === "no-permission") {
            permNaggedRef.current = true;
            try {
              needPermRef.current?.();
            } catch {
              /* 忽略 */
            }
          }
        }
      } catch {
        lastRef.current = "";
      }
    })();
  }, [state.enabled, state.line, state.next, state.color, state.sizeSp, state.dual, state.alpha, state.bg, state.lock, state.controls, state.playing, state.karaoke]);
}


export type MediaCommandHandler = (command: string) => void;

/**
 * 订阅原生媒体会话（锁屏 / 通知栏 / 耳机按键）的指令。
 *
 * 链路：
 *   锁屏按钮 -> 系统 MediaSession -> 原生服务回调 -> 插件 notifyListeners -> 这里
 *
 * 关键设计：网页仍是**唯一音源**。原生只负责把「用户按了播放/暂停/下一首」
 * 这个意图转达过来，真正的播放控制由网页自己执行，
 * 避免原生与网页两套播放状态互相打架。
 *
 * 浏览器 / PWA 环境下桥不存在，本 Hook 静默不做事。
 */
export function useNativeMediaCommands(
  handler: MediaCommandHandler,
  enabled = true
): void {
  /**
   * 用 ref 持有最新回调，避免 handler 每次变化都重新订阅原生事件。
   *
   * 注意写法：只能在 **effect 内**更新 ref.current。
   * 在渲染期间直接赋值会被 react-hooks/refs 判定为违规
   * （渲染必须是纯的，不能产生副作用）。
   */
  const handlerRef = useRef<MediaCommandHandler>(handler);

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === "undefined") return;

    let cancelled = false;
    let remove: (() => void) | undefined;

    void (async () => {
      const b = await getBridge();
      if (!b || cancelled) return;
      try {
        // 先注册事件监听，再告诉原生「我准备好了」，顺序不能反 ——
        // 否则原生正好在这一瞬间推来指令，会因为还没监听而丢掉。
        const sub = await b.addListener?.("mediaCommand", (data) => {
          const cmd = data?.command;
          if (typeof cmd === "string" && cmd) {
            try {
              handlerRef.current(cmd);
            } catch {
              /* 网页侧处理失败绝不能回溯影响原生 */
            }
          }
        });
        if (sub && typeof sub.remove === "function") remove = () => sub.remove?.();
        await b.setMediaCallback?.();
      } catch {
        /* 原生不支持时静默降级，锁屏按键暂时无效，但不影响播放 */
      }
    })();

    return () => {
      cancelled = true;
      try {
        remove?.();
      } catch {
        /* 取消订阅失败无所谓 */
      }
    };
  }, [enabled]);
}

/**
 * 画中画（PiP）原生能力 · 仅 Android APK 生效
 * ------------------------------------------------------------------
 * 把「能不能进 PiP、进 PiP 时带什么元数据、当前是否已在 PiP」
 * 收敛到一个 Hook：播放条按钮的渲染与点击都从这里取状态。
 *
 * 状态来源有两个，必须都接：
 *   1. 进入动作的返回值（enterPiP 的 { ok }）；
 *   2. 原生生命周期事件（onPictureInPictureModeChanged → pip:on/pip:off，
 *      包括用户从系统小窗退出、切到全屏等网页不感知的开合）。
 * 只信其中一个会漏状态：比如用户点系统返回退出 PiP，网页不更新就会
 * 把按钮错标成「已在 PiP」。
 *
 * 浏览器 / PWA 环境桥不存在，Hook 静默降级：inPiP 恒为 false、
 * enterPiP 返回 false，按钮在判定层就被隐藏（decidePiP 的 not-native）。
 */
export function useNativePiP(input: {
  /** 是否原生壳环境（Capacitor.isNativePlatform()） */
  isNative: boolean;
  /** 当前平台（Capacitor.getPlatform()） */
  platform: string;
  /** 系统 API 级别初值：浏览器传 0，原生挂载后异步刷新为真实值 */
  apiLevel: number;
  /** 是否正在播放 */
  playing: boolean;
  /** 当前曲目名（PiP 小窗标题） */
  title: string;
  /** 副标题：优先当前歌词行，退回歌手 */
  subtitle: string;
  /** 封面直链 */
  artwork: string;
}): {
  /** 按钮是否应渲染 */
  showButton: boolean;
  /** 当前是否处于画中画 */
  inPiP: boolean;
  /** 允许发起进入 */
  canEnter: boolean;
  /** 拒绝原因（canEnter 为 false 时给出，便于提示） */
  reason: PiPDecision["reason"];
  /** 发起进入画中画；非原生或不满足条件时直接返回 false */
  enter: () => Promise<boolean>;
} {
  /**
   * PiP 状态需要可响应：原生事件（进入/退出）与 API 级别查询都是异步到达，
   * 用 state 驱动重渲染，让按钮态与判定结果随桥状态同步更新。
   */
  const [inPiP, setInPiP] = useState(false);
  const [apiLevel, setApiLevel] = useState(input.apiLevel);

  // 挂载时查询一次系统 API 级别（原生壳才有；浏览器保持 0 → 判定为不支持）
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const b = await getBridge();
        if (!b?.getApiLevel || cancelled) return;
        const res = await b.getApiLevel();
        if (!cancelled && res && typeof res.apiLevel === "number" && res.apiLevel >= 0) {
          setApiLevel(res.apiLevel);
        }
      } catch {
        /* 查询失败保持初值，判定层按不支持处理 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 订阅原生 PiP 开合事件（pip:on / pip:off）
  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    let remove: (() => void) | undefined;

    void (async () => {
      const b = await getBridge();
      if (!b || cancelled) return;
      try {
        const sub = await b.addListener?.("mediaCommand", (data) => {
          const cmd = data?.command;
          if (cmd === "pip:on") setInPiP(true);
          else if (cmd === "pip:off") setInPiP(false);
        });
        if (sub && typeof sub.remove === "function") remove = () => sub.remove?.();
      } catch {
        /* 事件订阅失败不影响手动状态 */
      }
    })();

    return () => {
      cancelled = true;
      try {
        remove?.();
      } catch {
        /* 取消订阅失败无所谓 */
      }
    };
  }, []);

  // 进入动作：成功后同步本地状态
  const enter = async () => {
    try {
      const b = await getBridge();
      if (!b?.enterPiP) return false;
      const params = buildPiPParams({ title: input.title, subtitle: input.subtitle, artwork: input.artwork });
      const res = await b.enterPiP(params);
      if (res && res.ok === true) {
        setInPiP(true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const decision = decidePiP({
    isNative: input.isNative,
    platform: input.platform,
    apiLevel,
    playing: input.playing,
    inPiP,
  });

  return {
    showButton: decision.showButton,
    inPiP,
    canEnter: decision.canEnter,
    reason: decision.reason,
    enter,
  };
}

/** Capacitor 只在 APK 里存在；用动态 import + 运行时探测双重兜底 */
async function getBridge(): Promise<NativeBridge | null> {
  if (typeof window === "undefined") return null;
  try {
    // 静态 import 会把 Capacitor 打进浏览器包，故用运行时动态加载
    const mod = await import("@capacitor/core");
    const Capacitor = mod?.Capacitor as
      | (typeof mod.Capacitor & { Plugins?: Record<string, unknown> })
      | undefined;
    if (!Capacitor?.isNativePlatform?.()) return null;
    // Capacitor.Plugins 是运行时注册表，类型里没有；这里按需读取
    const plugin = Capacitor?.Plugins?.BackgroundAudio as NativeBridge | undefined;
    return plugin ?? null;
  } catch {
    // 非原生环境（浏览器 / PWA / 构建期）：静默降级，不影响任何播放逻辑
    return null;
  }
}

export type NativeBackgroundState = {
  /** 当前曲名，空则不下发 */
  title: string;
  /** 副标题：优先歌词，退回歌手 */
  subtitle: string;
  /** 封面直链 */
  artwork: string;
  /** 是否正在播放 */
  playing: boolean;
  /**
   * 当前曲目是否已被收藏：通知栏红心按钮空心/实心的依据。
   * 真值在网页的收藏表里（library.favorites），这里只负责把它送去原生显示。
   * 切歌时必须显式给值（哪怕是 false），否则上一首的红心会残留成下一首的。
   */
  liked?: boolean;
  /** 播放进度（毫秒）：锁屏进度条用，缺省 0 */
  position?: number;
  /** 歌曲总时长（毫秒）：没有它通知栏不画进度条，也无法拖动 */
  duration?: number;
};

/**
 * 把播放状态同步给原生前台服务。
 *
 * @param state 当前曲目 / 歌词 / 播放状态
 * @param enabled 用户是否开启「移动端后台保活」（设置面板可关）
 */
export function useNativeBackground(
  state: NativeBackgroundState,
  enabled = true
): void {
  const bridgeRef = useRef<NativeBridge | null>(null);
  const startedRef = useRef(false);
  const lastSyncAtRef = useRef(0);
  /** 上一次真正下发的字段快照：内容没变就不重复 IPC */
  const lastPayloadRef = useRef("");

  // 桥只取一次：Capacitor 插件在 App 生命周期内不会变
  useEffect(() => {
    let cancelled = false;
    void getBridge().then((b) => {
      if (!cancelled) bridgeRef.current = b;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 用户关掉保活开关：撤下常驻通知，交还系统默认行为
  useEffect(() => {
    if (enabled) return;
    const b = bridgeRef.current;
    if (!b?.stop || !startedRef.current) return;
    startedRef.current = false;
    lastPayloadRef.current = "";
    void b.stop().catch(() => {});
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;

    const sync = async () => {
      const b = bridgeRef.current ?? (await getBridge());
      if (!b) return;
      bridgeRef.current = b;

      /**
       * 内容没变化就不打扰系统（歌词没跳行时 currentTime 每 250ms 变一次，
       * 不比对的话会持续 IPC）。决策（含「状态迁移绕开节流」的真机回归
       * 护栏）在 lib/mediaSync 纯函数里，由单元测试钉住；这里只管执行。
       * 快照按字段显式取：state 整体进依赖会让每次渲染都重跑本 effect。
       */
      const snapshot = {
        title: state.title,
        subtitle: state.subtitle,
        artwork: state.artwork,
        playing: state.playing,
        duration: state.duration,
        liked: state.liked,
        /**
         * 播放位置必须进载荷：否则原生 MediaSession 的 position 恒为 0，
         * 通知栏 / 锁屏进度条不动（真机事故 2026-11-04）。
         * 秒级粒度即可，避免每秒多次 IPC。
         */
        position: Math.floor((state.position ?? 0) / 1000),
      };
      const decision = decideMediaSync(snapshot, lastPayloadRef.current, Date.now(), lastSyncAtRef.current);
      if (!decision.send) return;
      /**
       * 只有位置在自然推进时跳过：
       * 原生每秒自走时钟刷新 MediaSession，网页再逐秒推一遍纯属重复 IPC。
       * 每 10 秒强制发一次校准，seek/暂停/切歌等变化仍会立刻下发。
       */
      if (shouldSkipPositionSync(lastPayloadRef.current, snapshot, Date.now(), lastSyncAtRef.current)) {
        return;
      }
      const payload = buildMediaPayload(snapshot);
      lastSyncAtRef.current = Date.now();
      lastPayloadRef.current = payload;

      const args = {
        title: state.title || "Music Holo",
        artist: state.subtitle || "",
        artwork: state.artwork || "",
        playing: state.playing,
        liked: state.liked ?? false,
        position: state.position ?? 0,
        duration: state.duration ?? 0,
      };

      try {
        if (!startedRef.current) {
          // 先记标记再 await：避免两次并发同步都走 start 分支
          startedRef.current = true;
          const res = (await (b.start ? b.start(args) : Promise.resolve())) as
            | { ok?: boolean }
            | undefined;
          /**
           * 原生插件把内部异常都转成 { ok:false } 返回（不让网页崩），
           * 所以这里必须看返回值 —— 否则「服务没起来」会被误判成已启动，
           * 后面所有同步都走 update 分支，而 update 对未运行的 Service 是空操作，
           * 用户看到的现象就是「通知栏什么都没有、后台照样被杀」。
           */
          if (res && res.ok === false) startedRef.current = false;
        } else if (b.update) {
          const res = (await b.update(args)) as { ok?: boolean } | undefined;
          // update 失败（Service 已被系统回收）：摘掉标记，下一次调用重新拉起
          if (res && res.ok === false) startedRef.current = false;
        }
      } catch {
        // 原生失败绝不能影响网页播放：只记标记，下次继续尝试
        startedRef.current = false;
      }
    };

    void sync();
  }, [
    enabled,
    state.title,
    state.subtitle,
    state.artwork,
    state.playing,
    state.position,
    state.duration,
    state.liked,
  ]);

  // 停止播放且没有曲目时才收掉通知，避免暂停后通知立刻消失看不懂
  useEffect(() => {
    if (state.title) return;
    const b = bridgeRef.current;
    if (!b?.stop || !startedRef.current) return;
    startedRef.current = false;
    lastPayloadRef.current = "";
    void b.stop().catch(() => {});
  }, [state.title]);

  /**
   * 看门狗：前台服务被系统回收后自动重新拉起
   * ------------------------------------------------------------------
   * ★ 间隔为什么是 5 分钟，而不是原先的 20 秒 ★
   *
   * 真机日志暴露过一次严重故障：当时每 20 秒调一次 update 做探活，
   * 而 update 内部会走 startForegroundService()。系统即便发现服务已在运行，
   * 也要重新验证前台服务资格、重建通知、重新分配音频资源。
   * 日志里留下了 43 条内容完全相同的「前台服务已就绪」，
   * 音频线程被反复挤占，用户听到的就是「卡死、听不清」。
   *
   * 两个修正：
   *   1. 探活改用 ping()：纯读内存标记，零副作用，不碰通知与音频；
   *   2. 间隔放宽到 5 分钟：看门狗本来就是「服务真被杀了」的兜底，
   *      低内存回收是分钟级事件，5 分钟粒度绰绰有余。
   *
   * 浏览器环境里桥恒为 null，这个定时器完全不做事。
   */
  useEffect(() => {
    if (!enabled) return;

    const id = globalThis.setInterval(() => {
      void (async () => {
        const b = bridgeRef.current ?? (await getBridge());
        if (!b) return;
        bridgeRef.current = b;

        // 还没成功启动过：不在这里反复重试，交给 state 变化触发同步
        if (!startedRef.current) return;

        try {
          /**
           * 原生插件若还没实现 ping，返回 undefined ——
           * 此时**保持现状**，不要退回用 update 试探（那正是卡顿的元凶）。
           */
          const res = await b.ping?.();
          if (!res) return;
          if (res.running === false) {
            // 服务确实不在了：摘标记，下一次同步会重新拉起
            startedRef.current = false;
            lastPayloadRef.current = "";
          }
        } catch {
          // 探活失败不代表服务挂了（可能是 IPC 抖动），保持现状更安全
        }
      })();
    }, 5 * 60_000);
    return () => globalThis.clearInterval(id);
    /**
     * 依赖数组刻意**不含 state.***：
     * 看门狗只需要「服务还在吗」这一个信息，与正在播什么无关。
     * 把 state 拖进来会导致歌词每跳一句就重建一次定时器，
     * 定时器永远走不到触发点 —— 看门狗等于失效。
     */
  }, [enabled]);
}

export default useNativeBackground;

/**
 * 安卓壳启动地址自动纠正
 * ==================================================================
 * 问题：APK 里 WebView 加载的地址是**打包时**写死的（capacitor.config.json
 * 的 server.url）。一旦电脑换了 IP、或 cpolar 免费隧道重启换了域名，
 * App 下次打开就是白屏 / 转圈，用户只能重装。
 *
 * 解法：把用户/打包时确认过的地址存进 localStorage，页面每次启动时比一次；
 * 不一致就顺手跳过去。跳转前会先探活（3 秒超时），
 * 避免因为手输错地址把用户带到一个打不开的页面里出不来。
 *
 * 浏览器环境下恒为空串，本 Hook 直接返回，行为零变化。
 */
export function useServerUrlSelfHeal(): void {
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;
    if (typeof window === "undefined") return;

    const override = loadServerUrlOverride();
    if (!override) return;

    const current = window.location.origin;
    // origin 完全一致就不用折腾（含端口差异，端口不同也算换了地址）
    if (override === current) return;

    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 3000);
    void fetch(`${override}/api/health`, { signal: controller.signal, cache: "no-store" })
      .then((res) => {
        // 只有新地址确实活着才跳，避免把用户带进死路
        if (res.ok) window.location.replace(override);
      })
      .catch(() => {
        /* 新地址不可达：留在当前页，用户可在设置里再改 */
      })
      .finally(() => globalThis.clearTimeout(timer));
  }, []);
}
