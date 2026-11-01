/**
 * 歌词场景库（Lyric Scene Library）
 * ------------------------------------------------------------------
 * 架构：分类（category）× 场景（scene）两层。
 *   用户偏好千差万别：有人爱自然风光、有人爱二次元、有人要科技神秘感，
 *   因此场景按「类目」组织，类目下可挂任意多款同风格但不同画面/配色的场景
 *   （如自然风光类目：森林晨曦 / 银杏秋风 / 沙滩海浪 / 夕阳晚霞 / 雨中街区）。
 *
 * 每款场景打包四样东西：
 *   ① palette 三色分工：primary 结构色 / secondary 辅色 / accent 高光色
 *   ② backdrop 背景动效元件（纯 CSS，零网络请求）
 *   ③ particle 粒子层（≤26 个 DOM，CSS keyframes 驱动）
 *   ④ flow 卡拉OK 逐字渐变双色（由「场景配色」开关控制是否覆盖用户自选色）
 *
 * 硬约束（新增场景同样适用）：
 *   1. 可读性优先：每个场景都压暗（dim），歌词对比度不劣化；
 *   2. 性能红线：不开新 rAF / WebGL 上下文（Holo3DVisualizer 已占一个），
 *      全部动画 CSS 驱动、reduced-motion 下静止；
 *   3. 新增场景 = 加一条数据 + （如需要）一组 CSS，运行时只渲染激活的那款。
 */

export type SceneCategoryId = "main" | "minimal";

export type LyricSceneId =
  | "field" // 声场矩阵（GPU 粒子场）
  | "auto"
  | "orbit" // 星轨全息
  | "tape" // 暖金磁带
  | "nebula" // 深空星云
  | "pure"; // 纯歌词（零装饰专注模式）

/** 舞台背景层类型（纯 CSS 绘制；仅存 3 款装饰 + pure 的近黑聚焦） */
export type SceneBackdrop =
  | "orbit" // 旋转星轨（星轨全息）
  | "grain" // 胶片颗粒（暖金磁带）
  | "nebula" // 星云长河（canvas 绘制 + 音频交互，深空星云）
  | "void"; // 近黑聚焦微光（纯歌词，零动画）

/** 粒子层类型 */
export type SceneParticle =
  | "star" // 星点
  | "none";

export interface LyricScene {
  id: Exclude<LyricSceneId, "auto">;
  /** 场景名（设置面板直接展示） */
  name: string;
  /** 一句话说明这个场景适合什么心情 */
  hint: string;
  /** 结构色：网格 / 边框 / 主粒子 */
  primary: string;
  /** 辅色：第二团色雾 / 偶数粒子 / 渐变另一端 */
  secondary: string;
  /** 高光色：地平线辉光 / 星点 / 歌词光晕 */
  accent: string;
  /** 背景渐变起点（深色，保证白字可读） */
  bgFrom: string;
  /** 背景渐变终点 */
  bgTo: string;
  /** 卡拉OK 逐字渐变双色（from → to → from） */
  flow: { from: string; to: string };
  /** 背景/元件是否缓慢色相流转（自然系开、机械系关） */
  hueDrift: boolean;
  backdrop: SceneBackdrop;
  particle: SceneParticle;
  /** 背景压暗比例：0~1 的黑色覆盖 */
  dim: number;
}

/* ============================ 场景总纲表（v2 核心） ============================ */
/**
 * 「场景 = 总纲」：一个场景一次性声明整面舞台——
 *   背景层（上方 LyricScene 的 backdrop/vista/particle/palette）
 * + 左视觉实体（prop）
 * + 动效预算（motion：播放中整页允许的循环动画源数量上限）。
 * 不再有独立的 stageVisualMode 维度；用户的旧设置会迁移到对应场景。
 *
 * 预算语义（性能红线）：
 *   motion=1 → 该场景的全部循环动画（背景动效 + 粒子 + 左视觉）合并计算 ≤ 1 组；
 *             WebGL 只允许 prop=holo / galaxy 两类场景使用，且是唯一动效源。
 *   motion=0 → 纯静态专注模式（pure），播放时也不播放任何装饰动画。
 */
export type StagePropId = "holo" | "galaxy" | "field" | "vinyl" | "none";

export interface StageTotal {
  /** 左视觉实体 */
  prop: StagePropId;
  /** 播放中的装饰动效源预算 */
  motion: 0 | 1;
}

export const STAGE_TOTAL: Record<Exclude<LyricSceneId, "auto">, StageTotal> = {
  /* 三款主视觉：左视觉即灵魂（WebGL / 唱片各自是唯一动效源，背景保持克制） */
  orbit: { prop: "holo", motion: 1 }, // 星轨全息 → 全息声核
  nebula: { prop: "galaxy", motion: 1 }, // 深空星云 → 星河可视化
  field: { prop: "field", motion: 1 }, // 声场矩阵 → GPU 粒子场
  tape: { prop: "vinyl", motion: 1 }, // 暖金磁带 → 黑胶唱片
  /* 纯歌词：零装饰、单栏专注 */
  pure: { prop: "none", motion: 0 },
};

export function stageTotalOf(scene: LyricScene): StageTotal {
  return STAGE_TOTAL[scene.id];
}

/* ============================ 场景库定义 ============================ */

const D = (
  id: Exclude<LyricSceneId, "auto">,
  name: string,
  hint: string,
  primary: string,
  secondary: string,
  accent: string,
  bgFrom: string,
  bgTo: string,
  flowFrom: string,
  flowTo: string,
  hueDrift: boolean,
  backdrop: SceneBackdrop,
  particle: SceneParticle,
  dim: number
): LyricScene => ({ id, name, hint, primary, secondary, accent, bgFrom, bgTo, flow: { from: flowFrom, to: flowTo }, hueDrift, backdrop, particle, dim });

export const LYRIC_SCENES: Record<Exclude<LyricSceneId, "auto">, LyricScene> = {
  /* ---- 极简：纯歌词（零装饰专注模式） ---- */
  pure: D("pure", "纯歌词", "零装饰 · 近黑聚焦微光，单栏沉浸读词 / 通勤听书", "#8b93a8", "#a8aec2", "#e8eaf2", "#08080d", "#0b0b12", "#e8eaf2", "#ffffff", false, "void", "none", 0.55),
  /* ---- 三款主视觉 ---- */
  orbit: {
    id: "orbit",
    name: "星轨全息",
    hint: "光环旋转 · 星轨悬浮，适合神秘 / 太空 / 史诗氛围",
    primary: "#8b7cf6",
    secondary: "#5ec8f2",
    accent: "#e8e4ff",
    bgFrom: "#070a1c",
    bgTo: "#101433",
    flow: { from: "#a5b4fc", to: "#e0e7ff" },
    hueDrift: true,
    backdrop: "orbit",
    particle: "star",
    dim: 0.38,
  },
  tape: {
    id: "tape",
    name: "暖金磁带",
    hint: "暖琥珀 · 颗粒噪点，适合老歌 / 爵士 / City Pop",
    primary: "#d99a3f",
    secondary: "#a86b2c",
    accent: "#f5dfae",
    bgFrom: "#1a120a",
    bgTo: "#2b1e10",
    flow: { from: "#f5c86b", to: "#e08b4c" },
    hueDrift: false,
    backdrop: "grain",
    particle: "none",
    dim: 0.3,
  },
  nebula: {
    id: "nebula",
    name: "深空星云",
    hint: "星云长河 · 行星慢转 · 星点随歌声明灭，适合史诗 / 电子 / 空灵女声",
    primary: "#6d8cff",
    secondary: "#b46bff",
    accent: "#f0c987",
    bgFrom: "#03040f",
    bgTo: "#0a0a1f",
    flow: { from: "#a5b8ff", to: "#e9c8ff" },
    hueDrift: true,
    backdrop: "nebula",
    particle: "star",
    dim: 0.32,
  },
  field: {
    id: "field",
    name: "声场矩阵",
    hint: "万点粒子随频谱扩散聚拢 · 鼓点推波，适合电子 / 器乐 / 现场",
    primary: "#4fd1e0",
    secondary: "#8b7cf6",
    accent: "#ff7ab8",
    bgFrom: "#04060f",
    bgTo: "#0a1024",
    flow: { from: "#7fe3f0", to: "#c9a8ff" },
    hueDrift: true,
    backdrop: "void",
    particle: "none",
    dim: 0.3,
  },
};

/* ============================ 分类目录 ============================ */

export interface SceneCategory {
  id: SceneCategoryId;
  name: string;
  hint: string;
  scenes: LyricScene[];
}

export const SCENE_LIBRARY: SceneCategory[] = [
  { id: "main", name: "主视觉", hint: "左视觉即灵魂：全息声核 / 黑胶 / 星河 / 声场", scenes: [LYRIC_SCENES.orbit, LYRIC_SCENES.tape, LYRIC_SCENES.nebula, LYRIC_SCENES.field] },
  { id: "minimal", name: "极简专注", hint: "零装饰 · 把舞台留给歌词本身", scenes: [LYRIC_SCENES.pure] },
];

export const LYRIC_SCENE_LIST = Object.values(LYRIC_SCENES);

/** auto 的兜底场景：冷启动 / 无线索时的默认 */
export const AUTO_FALLBACK_SCENE: Exclude<LyricSceneId, "auto"> = "orbit";

/**
 * 启发式猜场景（仅供 auto 模式，明确告知用户「可一键更改」）。
 * 只用真实拿得到的线索（曲名/歌手文本），不假装懂歌曲情绪。
 * 场景库收敛后仅在三款主视觉间匹配（匹配不上 → 星轨全息）。
 */
export function guessScene(track: { name?: string; artist?: string; artists?: Array<{ name?: string }> } | null): Exclude<LyricSceneId, "auto"> {
  if (!track) return AUTO_FALLBACK_SCENE;
  const text = [track.name, track.artist, ...(track.artists?.map((a) => a.name) ?? [])].filter(Boolean).join(" ");
  // 复古/黑胶线索 → 暖金磁带；深空线索 → 深空星云；其余一律星轨全息
  if (/(jazz|爵士|city\s?pop|复古|老歌|经典|八零|九零|磁带|黑胶|vinyl)/i.test(text)) return "tape";
  if (/(星云|银河|星空|深空|宇宙|太空|星际|寰宇|nebula|galaxy)/i.test(text)) return "nebula";
  return "orbit";
}

/** 取实际生效的场景定义 */
export function resolveScene(
  sceneId: LyricSceneId,
  track: { name?: string; artist?: string; artists?: Array<{ name?: string }> } | null
): LyricScene {
  if (sceneId !== "auto") return LYRIC_SCENES[sceneId];
  return LYRIC_SCENES[guessScene(track)];
}

/** 场景 CSS 变量（供内联样式注入，globals.css 各层消费） */
export function sceneStyleVars(scene: LyricScene): React.CSSProperties {
  return {
    ["--scene-primary" as string]: scene.primary,
    ["--scene-secondary" as string]: scene.secondary,
    ["--scene-accent" as string]: scene.accent,
    ["--scene-glow" as string]: scene.accent,
    ["--scene-bg-from" as string]: scene.bgFrom,
    ["--scene-bg-to" as string]: scene.bgTo,
    ["--scene-dim" as string]: String(scene.dim),
    ["--scene-flow-from" as string]: scene.flow.from,
    ["--scene-flow-to" as string]: scene.flow.to,
  } as React.CSSProperties;
}

/* ============================ 歌词形态库 ============================ */
/**
 * 「歌词页形态」= 整页歌词的排版性格，不只是背景换皮：
 *   字体族 × 字距 × 字重 × 当前句字号/光晕 × 入场动效。
 * 场景（背景氛围）与形态（文字性格）正交但成对出现——
 * 银杏秋风配楷体宽字距才有诗意，赛博网格配等宽霓虹才够冷峻。
 *
 * 红线：全部用系统字体栈，零网络请求（不加载 webfont）。
 * 字体族带跨平台回退；即便某平台字体回退，字距/字重/强调/入场仍让形态可辨识。
 */
export type LyricFormId = "kai" | "clean" | "mono" | "pop" | "soft" | "vast";

export interface LyricForm {
  id: LyricFormId;
  /** 形态名（设置面板展示） */
  name: string;
  /** 一句话说明文字性格 */
  hint: string;
  /** 字体族（系统栈，零加载） */
  family: string;
  /** 当前句字重 / 邻句字重 */
  weight: number;
  idleWeight: number;
  /** 当前句字距 / 邻句字距 */
  tracking: string;
  idleTracking: string;
  /** 当前句字号倍率（相对用户设置的字号） */
  scale: number;
  /** 邻句透明度 */
  idleOpacity: number;
  /** 当前句光晕强度 */
  glow: "soft" | "strong";
  /** 入场动效（globals.css 按 data-form 选择） */
  entrance: "rise" | "pop" | "focus" | "bounce" | "drift" | "vast";
}

export const LYRIC_FORMS: Record<LyricFormId, LyricForm> = {
  kai: {
    id: "kai",
    name: "楷体诗韵",
    hint: "楷体宽字距 · 上浮入场，像把歌词写成一首诗",
    family: '"KaiTi","STKaiti","楷体","FangSong","Songti SC",serif',
    weight: 600,
    idleWeight: 400,
    tracking: "0.14em",
    idleTracking: "0.1em",
    scale: 1.0,
    idleOpacity: 0.38,
    glow: "soft",
    entrance: "rise",
  },
  clean: {
    id: "clean",
    name: "清爽圆体",
    hint: "圆黑轻字距 · 轻弹入场，干净轻快的夏日感",
    family: '"PingFang SC","Hiragino Sans GB","Microsoft YaHei UI","微软雅黑",system-ui,sans-serif',
    weight: 600,
    idleWeight: 400,
    tracking: "0.02em",
    idleTracking: "0.01em",
    scale: 0.98,
    idleOpacity: 0.42,
    glow: "soft",
    entrance: "pop",
  },
  mono: {
    id: "mono",
    name: "霓虹等宽",
    hint: "等宽宽字距 · 模糊聚焦入场，信号接入般的冷峻",
    family: '"Cascadia Code","Cascadia Mono","Consolas","Microsoft YaHei",ui-monospace,monospace',
    weight: 700,
    idleWeight: 400,
    tracking: "0.16em",
    idleTracking: "0.08em",
    scale: 0.92,
    idleOpacity: 0.34,
    glow: "strong",
    entrance: "focus",
  },
  pop: {
    id: "pop",
    name: "元气弹跳",
    hint: "圆黑加粗 · 弹跳过冲入场，动漫 OP 的元气感",
    family: '"Yuanti SC","PingFang SC","Hiragino Sans GB","Microsoft YaHei UI",sans-serif',
    weight: 700,
    idleWeight: 500,
    tracking: "0.01em",
    idleTracking: "0.01em",
    scale: 1.02,
    idleOpacity: 0.45,
    glow: "soft",
    entrance: "bounce",
  },
  soft: {
    id: "soft",
    name: "静谧细体",
    hint: "细体大字距 · 极缓淡入，呼吸一样安静的深夜感",
    family: '"PingFang SC","Hiragino Sans GB","Microsoft YaHei UI","微软雅黑",sans-serif',
    weight: 400,
    idleWeight: 300,
    tracking: "0.26em",
    idleTracking: "0.18em",
    scale: 1.0,
    idleOpacity: 0.3,
    glow: "soft",
    entrance: "drift",
  },
  vast: {
    id: "vast",
    name: "星穹辽阔",
    hint: "细体超宽字距 · 缓聚焦放大入场，像把歌词写进星云尺度",
    family: '"PingFang SC","Hiragino Sans GB","Microsoft YaHei UI","微软雅黑",sans-serif',
    weight: 300,
    idleWeight: 200,
    tracking: "0.34em",
    idleTracking: "0.22em",
    scale: 1.04,
    idleOpacity: 0.26,
    glow: "soft",
    entrance: "vast",
  },
};

/** 场景默认绑定的形态（用户可用「场景形态」开关整体关闭回退） */
const SCENE_FORM: Record<Exclude<LyricSceneId, "auto">, LyricFormId> = {
  pure: "clean",
  orbit: "mono",
  tape: "kai",
  nebula: "vast",
  field: "vast",
};

/** 取场景对应形态 */
export function sceneForm(scene: LyricScene): LyricForm {
  return LYRIC_FORMS[SCENE_FORM[scene.id]];
}

/* ============================ 沉浸实景画面 ============================ */
/**
 * 「实景画面（vista）」已随场景库收敛而移除：
 * 剩余三款主视觉（星轨全息 / 暖金磁带 / 深空星云）均使用各自的
 * 抽象背景元件（orbit / grain / nebula canvas），无需分层实景绘制。
 * 保留 LyricScene.tsx 中的 vista 渲染分支以兼容外部数据，但此表恒为 null。
 */
export function sceneVista(_scene: LyricScene): null {
  return null;
}
