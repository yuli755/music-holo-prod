/**
 * 系统媒体命令的网页侧处置（零 React / 零浏览器依赖）
 * ==================================================================
 * 抽出来的理由与 mediaSync.ts 相同：这段逻辑踩过真机事故 ——
 * 2026-11-05 实测「App 在后台时通知栏暂停键无效」：
 *
 *   · 旧实现里，MediaSession 回调只把指令转发给网页（dispatchToWeb），
 *     而后台 WebView 的 JS 被系统冻结，指令送到没人执行 → 暂停无效；
 *   · 改成原生直控 ExoPlayer 后，音频与 MediaSession 立刻响应，
 *     但网页侧仍按旧逻辑对同一条指令再 toggle 一次，
 *     两边对着干 → 状态错乱（原生已暂停，网页又 toggle 成播放）。
 *
 * 所以职责必须分清：
 *   · **原生管音频真的动**（后台也生效）
 *   · **网页管界面跟着变**（只同步状态，不再操作音频）
 *
 * 决策抽成纯函数，由单元测试钉死，避免再被改回去。
 */

/** 网页侧收到系统媒体命令后该做什么 */
export type MediaCommandAction =
  /** 只同步本地播放状态（原生已操作音频，网页不再动音频） */
  | "sync-playing"
  /** 只同步本地暂停状态 */
  | "sync-paused"
  /** 切到下一首：网页需要自己推进队列（原生无队列概念） */
  | "next"
  /** 切到上一首 */
  | "previous"
  /** 定位：网页按时间戳跳转（原生已先落位，这里同步给音频） */
  | "seek"
  /** 与播放控制无关的动作（收藏、桌面歌词等），原样透传 */
  | "passthrough";

/**
 * 判定一条媒体命令在网页侧该如何处置。
 *
 * @param command 来自原生的命令串：
 *   play / pause / next / previous / seek:<ms> / like / lyric / toggle ...
 */
export function resolveMediaCommandAction(command: string): MediaCommandAction {
  if (command === "play") return "sync-playing";
  if (command === "pause") return "sync-paused";
  if (command === "next") return "next";
  if (command === "previous") return "previous";
  if (command.startsWith("seek:")) return "seek";
  return "passthrough";
}

/**
 * 「正在播放」这个界面状态该不该因为这条命令而改变。
 *
 * 原生直控后，网页收到 play/pause 只该**对齐**原生状态，
 * 不能像以前那样 toggle —— 否则两边对着干。
 */
export function shouldSyncPlayingState(action: MediaCommandAction): boolean {
  return action === "sync-playing" || action === "sync-paused";
}
