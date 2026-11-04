/**
 * 原生通知同步的**纯决策逻辑**（零 React / 零浏览器依赖）
 * ==================================================================
 * 抽出来的理由与 mediaSeek.ts 完全相同：这段逻辑踩过真机事故 ——
 * 上一版把 pause 事件吃进 1.2s 节流窗口，暂停后 payload 永不再变，
 * 「已暂停」永远传不到原生（通知栏进度外推飞掉、图标错位、锁屏按键
 * 基于错误状态操作）。事故级语义必须有单元测试钉住，而不是只靠验收台账。
 *
 * 载荷格式（"|" 分隔，**索引有意义**，前后都按同一约定解析）：
 *   0=title  1=subtitle  2=artwork  3=playing  4=duration  5=liked  6=position(秒)
 * 追加字段只允许加在**末尾**（liked 是 2026-10-23 这样加进来的，
 * position 是 2026-11-04 加的），否则旧会话遗留的 5 段载荷会被错位读出。
 */

export const NATIVE_SYNC_THROTTLE_MS = 1200;

export type MediaSyncSnapshot = {
  title: string;
  subtitle: string;
  artwork: string;
  playing: boolean;
  duration?: number;
  liked?: boolean;
  /**
   * 播放位置（秒）。
   *
   * ★ 2026-11-04 真机事故：载荷里原本没有位置，原生 MediaSession 的
   * position 永远是 0，通知栏 / 锁屏进度条一动不动 —— 用户看到的就是
   * 「后台没在播」。位置必须随载荷下发，原生才知道进度条从哪开始。
   *
   * 位置以**秒**为粒度（整数秒）：既够显示，又让 payload 每秒最多变一次，
   * 与 1.2s 节流窗配合后 IPC 频率约 1 次/秒，可接受。
   */
  position?: number;
};

/** 内容比对键：见文件头的索引约定 */
export function buildMediaPayload(s: MediaSyncSnapshot): string {
  return `${s.title}|${s.subtitle}|${s.artwork}|${s.playing}|${s.duration ?? 0}|${s.liked ?? false}|${Math.floor(s.position ?? 0)}`;
}

export type SyncDecision = {
  send: boolean;
  /**
   * unchanged  = 内容与上一帧完全一致，不打扰系统；
   * throttled  = 只是高频内容变化（如歌词跳行带来的 artwork 抖动），落在节流窗内；
   * first      = 首次同步（无历史载荷）；
   * new-track  = 换歌（title 段变化），必须无视节流；
   * state-change = 状态机迁移（播放↔暂停、点赞↔取消），必须无视节流；
   * interval   = 节流窗口自然到期。
   */
  reason: "unchanged" | "throttled" | "first" | "new-track" | "state-change" | "interval";
};

/**
 * 给定当前快照与上一次成功下发的载荷，决定是否该向原生发这次同步。
 * 纯函数：时间（now / lastSyncAt）由调用方注入，测试可控。
 */
export function decideMediaSync(
  s: MediaSyncSnapshot,
  prevPayload: string,
  now: number,
  lastSyncAt: number
): SyncDecision {
  const payload = buildMediaPayload(s);
  if (payload === prevPayload) return { send: false, reason: "unchanged" };

  /**
   * ★ 状态机迁移必须绕开节流 ★（真机故障的正式回归护栏）
   * 播放/暂停与点赞都是低频关键事件；节流是为高频歌词刷新准备的，
   * 两者绝不共用一个闸门。prevPayload 为空串（首次/重置后）时
   * 不做迁移判定，只走 first/interval 分支。
   */
  const prevArr = prevPayload.split("|");
  const wasPlaying = prevPayload.length ? prevArr[3] === "true" : null;
  // 段数 > 5 才可能是含 liked 的新格式；旧 5 段载荷不判 liked 迁移（防错位误报）
  const wasLiked = prevArr.length > 5 ? prevArr[5] === "true" : null;
  const isStateChange =
    (wasPlaying !== null && s.playing !== wasPlaying) ||
    (wasLiked !== null && (s.liked ?? false) !== wasLiked);
  // 换歌判定沿用历史行为：只比 title 段（prevPayload 空时 [0]="" → 必判新）
  const isNewTrack = typeof s.title === "string" && s.title !== prevArr[0];

  if (isNewTrack) return { send: true, reason: prevPayload.length ? "new-track" : "first" };
  if (isStateChange) return { send: true, reason: "state-change" };
  if (now - lastSyncAt >= NATIVE_SYNC_THROTTLE_MS) return { send: true, reason: "interval" };
  return { send: false, reason: "throttled" };
}
