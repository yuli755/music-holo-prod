/**
 * 歌词舞台左视觉的层叠与互斥规则
 * ------------------------------------------------------------------
 * 这里把两件曾经出过问题的事固化成可测试的纯函数：
 *
 * 1. 层叠分工。原先所有视觉元素都是裸的 `absolute inset-0`，没有任何
 *    z-index，谁后渲染谁在上，纯靠 DOM 顺序 —— 唱片与 3D 可视化因此重叠。
 *
 * 2. 形态互斥。3D 的挂载条件原先用场景声明的 `prop`，而黑胶/封面用的是
 *    用户显式选择后的 `effectiveProp`。两者在「holo 场景下手动切到黑胶」
 *    时并不一致，导致 3D 盖在唱片上。
 */

/** 左视觉实体形态 */
export type StageProp = "none" | "vinyl" | "cover" | "holo" | "galaxy" | "field";

/** WebGL 形态：同一时刻只允许其中一个在场（移动端对上下文数量与显存都敏感） */
export const WEBGL_PROPS = ["holo", "galaxy", "field"] as const;
export type WebGLProp = (typeof WEBGL_PROPS)[number];

/** 用户显式选择的视图 */
export type StageViewMode = "scene" | "vinyl" | "cover" | "lyric";

/** 从首页播放器逐层进入的舞台层级 */
export type StageLevel = "home" | "player" | "lyrics";

/** 四层舞台的 z 轴分工 */
export const STAGE_LAYER = {
  /** 氛围层：光束、地台光晕等纯装饰，永远在最底 */
  ambient: 0,
  /** 实体层：黑胶 / 封面 / 3D 可视化，三者互斥 */
  subject: 10,
  /** 信息层：叠在实体上的角标与状态遮罩 */
  info: 20,
  /** 交互层：需要点击的控件 */
  control: 30,
} as const;

/**
 * 计算最终生效的左视觉形态。
 *
 * 用户显式选择的视图优先于场景声明 —— 这是原本就有的产品规则，
 * 问题只在于当时没有让 3D 的挂载条件也遵守它。
 */
export function resolveEffectiveProp(viewMode: StageViewMode, sceneProp: StageProp): StageProp {
  if (viewMode === "vinyl") return "vinyl";
  if (viewMode === "cover") return "cover";
  return sceneProp;
}

/**
 * 3D 可视化是否应该挂载。
 *
 * 必须基于 effectiveProp 判断，否则会与黑胶/封面同时出现并互相遮挡。
 * 另外两个前置条件：动效档位不能是 off，且必须有音频源（否则频谱为空）。
 */
export function shouldMount3D(
  kind: WebGLProp,
  effectiveProp: StageProp,
  motionActive: boolean,
  hasAudioSource: boolean
): boolean {
  return effectiveProp === kind && motionActive && hasAudioSource;
}

/**
 * 同一时刻在场的实体层形态。
 *
 * 返回数组而非单值，便于测试直接断言「永远不超过一个」。
 */
export function activeSubjects(
  effectiveProp: StageProp,
  motionActive: boolean,
  hasAudioSource: boolean
): StageProp[] {
  const subjects: StageProp[] = [];
  if (effectiveProp === "vinyl") subjects.push("vinyl");
  if (effectiveProp === "cover") subjects.push("cover");
  // 遍历全部 WebGL 形态，新增形态只需登记到 WEBGL_PROPS，互斥断言自动覆盖
  for (const kind of WEBGL_PROPS) {
    if (shouldMount3D(kind, effectiveProp, motionActive, hasAudioSource)) subjects.push(kind);
  }
  return subjects;
}

/**
 * 窄屏的分层展示顺序。
 *
 * 参考网易云播放页的信息层级：先看「正在播放什么」（封面/黑胶），
 * 想读词再进一层（歌词）。顶栏因此只需要返回与更多两个控件，
 * 不必把三个 28px 的视图切换挤在同一行。
 *
 * 点击舞台内容区按这个顺序循环，回到起点形成闭环。
 */
export const STAGE_CYCLE: StageViewMode[] = ["scene", "lyric"];

/** 三层入口的固定顺序：从首页轻量播放器逐层打开到歌词详情。 */
export const STAGE_LEVELS: StageLevel[] = ["home", "player", "lyrics"];

/** 返回点击下一层；歌词详情是最深层，不再继续打开。 */
export function nextStageLevel(current: StageLevel): StageLevel {
  const i = STAGE_LEVELS.indexOf(current);
  if (i < 0) return "home";
  return STAGE_LEVELS[Math.min(i + 1, STAGE_LEVELS.length - 1)];
}

/** 返回点击上一层；首页已经是最外层。 */
export function previousStageLevel(current: StageLevel): StageLevel {
  const i = STAGE_LEVELS.indexOf(current);
  if (i <= 0) return "home";
  return STAGE_LEVELS[i - 1];
}

/**
 * 计算点击舞台后的下一个视图。
 *
 * 不在循环表里的视图（用户从宽屏 pill 显式选的 vinyl/cover）
 * 一律回到 scene，保证点击行为始终可预期。
 */
export function nextStageView(current: StageViewMode): StageViewMode {
  const i = STAGE_CYCLE.indexOf(current);
  if (i < 0) return STAGE_CYCLE[0];
  return STAGE_CYCLE[(i + 1) % STAGE_CYCLE.length];
}

/**
 * 单击与双击的区分窗口（毫秒）。
 *
 * 低于这个值双击会被拆成两次单击（用户想暂停，结果视图跳了两次）；
 * 高于这个值单击响应会明显发木。250ms 是移动端常用的折中值，
 * 也与系统双击阈值接近。
 */
export const DOUBLE_TAP_MS = 250;

/** 点击意图 */
export type TapIntent = "single" | "double";

/**
 * 判断这次点击应当视为单击还是双击。
 *
 * 调用方记录上一次点击时间戳，传入本次时间戳即可。
 * 返回 double 时调用方应撤销上一次单击的待执行动作。
 */
export function classifyTap(nowMs: number, lastTapMs: number | null): TapIntent {
  if (lastTapMs === null) return "single";
  return nowMs - lastTapMs <= DOUBLE_TAP_MS ? "double" : "single";
}

/** 左栏是否可见：纯歌词视图隐藏左栏，none 形态也没有左视觉 */
export function isLeftColumnVisible(viewMode: StageViewMode, effectiveProp: StageProp): boolean {
  if (viewMode === "lyric") return false;
  return effectiveProp !== "none";
}
