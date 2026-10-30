import type { CSSProperties } from "react";

/**
 * 悬浮歌词美学与后台保活配置
 * ------------------------------------------------------------------
 * 这里是「唯一事实来源」：悬浮歌词组件与设置中心共用同一份类型、默认值与
 * 选项表，避免两处各写一套导致配置漂移。
 *
 * 持久化统一走 src/lib/settings.ts 的 PersistedSettings.floating，
 * 不再单独占用 localStorage key（旧 key 会在加载时自动迁移过来）。
 */

export type FloatingLyricColor =
  | "cyan"
  | "crimson"
  | "gold"
  | "aurora"
  | "white"
  | "violet"
  | "emerald"
  | "sunset";

export type FloatingLyricBg = "transparent" | "glass" | "dark" | "pure" | "neon" | "cyber";

export type FloatingLyricMode = "single" | "dual" | "multi" | "translation";
export type FloatingLyricFont = "rounded" | "song" | "calligraphy" | "system" | "mono";

export interface FloatingLyricSettings {
  /** 字号 14 ~ 36 */
  fontSize: number;
  fontFamily: FloatingLyricFont;
  color: FloatingLyricColor;
  bgStyle: FloatingLyricBg;
  mode: FloatingLyricMode;
  /** 背景不透明度 0 ~ 1（0 = 完全纯透） */
  opacity: number;
  /** 锁定后不可拖动、点击穿透 */
  locked: boolean;
  /** 长句自动换行，防止截断 */
  wordWrap: boolean;
  /** 文字抗环境描边（浅色壁纸下保证可读） */
  textStroke: boolean;
  /**
   * 逐字颜色流转（卡拉OK 式染色）：随着播放逐字从暗色翻成主题亮色。
   * 逐字时间轴优先取音源 yrc 逐字歌词；拿不到时按行时长逐字估算，故所有歌曲都生效。
   */
  wordFlow: boolean;
  /**
   * 滚动跟随：换行时整条歌词轨平滑上滑一行（网易云桌面歌词手感）。
   * 旧句被裁剪区自然推出、新句滑入，中途两行同时可见，没有「先消失再出现」的延迟感。
   */
  lineFade: boolean;
  /** 景深：非当前句做透明度衰减。（虚化/缩放已移除，只保留主次分明） */
  depthOfField: boolean;
  /** 闲置淡出：一段时间无交互且歌词未换行时，整块悬浮歌词优雅退到背景，指针一动立刻恢复 */
  idleFade: boolean;
  /**
   * 跨应用悬浮通道：优先使用「文档画中画（Document Picture-in-Picture）」开一个真正的
   * 系统级置顶窗口来渲染悬浮歌词 DOM（保留整列滑动跟随 / 逐字染色等全部效果）；
   * 不支持时自动回退到画布视频流画中画（效果为绘制近似，但兼容性更广）。
   */
  docPip: boolean;
  /** 切换到后台时自动进入系统画中画小窗，让悬浮歌词继续可见（桌面端） */
  autoPip: boolean;
  /** 把当前歌词同步到系统媒体控件：手机锁屏 / 通知栏 / 桌面媒体面板 */
  mediaLyric: boolean;
  /**
   * 移动端后台保活（上限策略）：「锁屏 / 切到微信等其它 App 也能继续听 + 看歌词」。
   * 原理：在播放启动的同一次用户手势栈内开启一道接近无声的静音音频，
   * 让本页持续持有「正在发声的音频会话」，系统才不会在息屏后冻结页面。
   */
  mobileKeepAlive: boolean;
  /**
   * 跨应用悬浮歌词（仅安卓 App）：在其它应用之上盖一个系统级歌词小窗。
   * 实现走原生 TYPE_APPLICATION_OVERLAY，需要用户在系统设置里
   * 手动授予「显示在其他应用上层」。浏览器 / PWA 下该开关不生效。
   */
  overlayLyric: boolean;
  /**
   * 桌面小窗不透明度 20~100（%）。低于 20 会被原生端夹到 20，
   * 否则用户很容易把窗口调成"完全看不见"再以为功能坏了。
   */
  overlayAlpha: number;
  /** 桌面小窗背景底衬：0 无底（最干净）/ 1 半透明黑 / 2 圆角深色胶囊（浅色壁纸上最清晰） */
  overlayBg: 0 | 1 | 2;
  /** 桌面小窗位置锁定：开着时拖动无效、且触摸穿透到下层应用（不会挡住微信的操作） */
  overlayLock: boolean;
  /**
   * 桌面小窗播放控制：开启后小窗底部多一排「上一首 / 播放暂停 / 下一首」。
   * 对标网易云桌面歌词的 CLICK_NEXT_BUTTON_DESKTOP_LYRIC / CLICK_PREV_BUTTON_DESKTOP_LYRIC：
   * 用户在别的应用里也能不打断当前应用直接切歌。
   * 默认关：小窗默认只显示歌词本体，保持极简、不挡内容。
   */
  overlayControls: boolean;

  /** 媒体通知里展示的歌词行数：1 = 仅当前句；2 = 当前句 + 下一句预告
   * （系统媒体控件只有「标题 / 副标题 / 专辑」三级文本位，2 是关键场景下的信息量上限） */
  mediaLyricLines: 1 | 2;
  /**
   * 单曲播放失败时自动跳过的秒数上限（0 = 关闭自动跳跃，直接如实报错）。
   * 移动端后台排查困难，"整队列在你看不见时静默空转"比"停下来报错"体验更差。
   */
  autoSkipSec: number;
  /**
   * 悬浮卡片 / 小窗的氛围粒子：把全屏舞台的「歌词场景」（用户自选的氛围包）
   * 以轻量形态（≤6 个粒子）同步到卡片与文档小窗。
   * 关闭后卡片只保留纯色/毛玻璃背景，更极简。
   */
  sceneFx: boolean;
}

export const DEFAULT_FLOATING_SETTINGS: FloatingLyricSettings = {
  fontSize: 22,
  fontFamily: "rounded",
  color: "cyan",
  bgStyle: "transparent",
  mode: "dual",
  opacity: 0,
  locked: false,
  wordWrap: false,
  textStroke: true,
  wordFlow: true,
  lineFade: true,
  depthOfField: true,
  idleFade: true,
  docPip: true,
  autoPip: true,
  mediaLyric: true,
  mobileKeepAlive: true,
  /**
   * 默认关：跨应用悬浮窗需要用户去系统设置里手动授权，
   * 默认开着只会让首次使用时莫名其妙地被引导去授权页。
   */
  overlayLyric: false,
  overlayAlpha: 100,
  overlayBg: 0,
  overlayLock: false,
  overlayControls: false,
  mediaLyricLines: 2,
  autoSkipSec: 30,
  sceneFx: true,
};

/** 旧版独立存储 key：仅用于一次性迁移 */
export const LEGACY_FLOATING_STORAGE_KEY = "music-holo-floating-lyric-settings-v3";
/** 悬浮窗位置记忆（保留独立 key，属于瞬时布局而非偏好） */
export const FLOATING_POS_STORAGE_KEY = "music-holo-floating-lyric-pos-v3";

export const FLOATING_FONT_OPTIONS: Record<
  FloatingLyricFont,
  { label: string; desc: string; family: string }
> = {
  rounded: {
    label: "圆润优美",
    desc: "温暖流线",
    family: "'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', ui-rounded, system-ui, sans-serif",
  },
  song: {
    label: "风雅明朝",
    desc: "诗意衬线",
    family: "'Songti SC', 'Source Han Serif CN', 'Noto Serif CJK SC', 'STSong', SimSun, serif",
  },
  calligraphy: {
    label: "行楷墨韵",
    desc: "国风墨韵",
    family: "'Kaiti SC', 'STKaiti', 'KaiTi', 'FZKai-Z03S', 'Songti SC', serif",
  },
  system: {
    label: "现代极简",
    desc: "流行黑体",
    family: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  },
  mono: {
    label: "赛博等宽",
    desc: "科技律动",
    family: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
  },
};

export const FLOATING_COLOR_STYLES: Record<
  FloatingLyricColor,
  { label: string; gradient: string; glow: string; preview: string; solid: string }
> = {
  cyan: {
    label: "赛博青",
    gradient: "from-[#38ef7d] via-[#11998e] to-[#38ef7d]",
    glow: "rgba(56, 239, 125, 0.55)",
    preview: "#11998e",
    solid: "#38ef7d",
  },
  crimson: {
    label: "全息绯红",
    gradient: "from-[#ff0844] via-[#ff4e50] to-[#f9d423]",
    glow: "rgba(255, 8, 68, 0.65)",
    preview: "#ff0844",
    solid: "#ff0844",
  },
  violet: {
    label: "幻梦紫罗兰",
    gradient: "from-[#b224ef] via-[#7579ff] to-[#e0c3fc]",
    glow: "rgba(178, 36, 239, 0.6)",
    preview: "#b224ef",
    solid: "#b224ef",
  },
  gold: {
    label: "流金岁月",
    gradient: "from-[#f6d365] via-[#fda085] to-[#f6d365]",
    glow: "rgba(246, 211, 101, 0.6)",
    preview: "#f6d365",
    solid: "#f6d365",
  },
  emerald: {
    label: "翠玉微光",
    gradient: "from-[#00b09b] via-[#96c93d] to-[#00b09b]",
    glow: "rgba(0, 176, 155, 0.55)",
    preview: "#00b09b",
    solid: "#00b09b",
  },
  sunset: {
    label: "落日余晖",
    gradient: "from-[#fa709a] via-[#fee140] to-[#fa709a]",
    glow: "rgba(250, 112, 154, 0.6)",
    preview: "#fa709a",
    solid: "#fa709a",
  },
  aurora: {
    label: "极光极彩",
    gradient: "from-[#00c6ff] via-[#0072ff] to-[#f093fb]",
    glow: "rgba(0, 198, 255, 0.6)",
    preview: "#00c6ff",
    solid: "#00c6ff",
  },
  white: {
    label: "通透纯白",
    gradient: "from-[#ffffff] via-[#e2e8f0] to-[#cbd5e1]",
    glow: "rgba(255, 255, 255, 0.5)",
    preview: "#ffffff",
    solid: "#ffffff",
  },
};

export const FLOATING_BG_STYLES: Record<
  FloatingLyricBg,
  { label: string; desc: string; styleGen: (opacity: number, glow: string) => CSSProperties }
> = {
  transparent: {
    label: "完全纯透",
    desc: "100%透明无黑底",
    styleGen: (opacity) => ({
      background: opacity > 0 ? `rgba(0, 0, 0, ${opacity * 0.4})` : "transparent",
      borderColor: opacity > 0 ? "rgba(255, 255, 255, 0.15)" : "transparent",
      boxShadow: opacity > 0 ? `0 10px 30px rgba(0,0,0,0.3)` : "none",
      backdropFilter: opacity > 0 ? `blur(${Math.round(opacity * 16)}px)` : "none",
    }),
  },
  glass: {
    label: "晶莹毛玻璃",
    desc: "高透光微光",
    styleGen: (opacity, glow) => ({
      background: `rgba(13, 17, 32, ${opacity})`,
      borderColor: "rgba(255, 255, 255, 0.2)",
      boxShadow: `0 20px 60px rgba(0,0,0,0.55), 0 0 35px ${glow}`,
      backdropFilter: "blur(24px)",
    }),
  },
  dark: {
    label: "深空黑曜石",
    desc: "纯黑沉浸",
    styleGen: (opacity, glow) => ({
      background: `rgba(4, 6, 14, ${opacity})`,
      borderColor: "rgba(255, 255, 255, 0.12)",
      boxShadow: `0 24px 64px rgba(0,0,0,0.8), 0 0 25px ${glow}`,
      backdropFilter: "blur(16px)",
    }),
  },
  pure: {
    label: "微光深透",
    desc: "极淡烟熏黑",
    styleGen: (opacity) => ({
      background: `rgba(0, 0, 0, ${Math.min(0.4, opacity * 0.45)})`,
      borderColor: "rgba(255, 255, 255, 0.08)",
      boxShadow: "none",
      backdropFilter: "blur(8px)",
    }),
  },
  neon: {
    label: "赛博霓虹",
    desc: "渐变彩色光芒",
    styleGen: (opacity, glow) => ({
      background: `linear-gradient(135deg, rgba(20,10,35,${opacity}), rgba(8,20,40,${opacity}))`,
      borderColor: "rgba(100, 220, 255, 0.4)",
      boxShadow: `0 20px 60px rgba(0,0,0,0.6), 0 0 45px ${glow}, inset 0 0 20px rgba(255,255,255,0.05)`,
      backdropFilter: "blur(28px)",
    }),
  },
  cyber: {
    label: "暗金幻境",
    desc: "金色奢华",
    styleGen: (opacity, glow) => ({
      background: `linear-gradient(135deg, rgba(28,22,12,${opacity}), rgba(10,12,20,${opacity}))`,
      borderColor: "rgba(255, 215, 100, 0.35)",
      boxShadow: `0 20px 60px rgba(0,0,0,0.65), 0 0 35px ${glow}`,
      backdropFilter: "blur(20px)",
    }),
  },
};

export const FLOATING_MODE_OPTIONS: Array<{ id: FloatingLyricMode; label: string; desc: string }> = [
  { id: "single", label: "单行聚焦", desc: "只显示当前一句，最干净" },
  { id: "dual", label: "上下双行", desc: "当前句 + 下一句预告" },
  { id: "multi", label: "三行瀑布", desc: "上一句 / 当前 / 下一句" },
  { id: "translation", label: "译文优先", desc: "当前句 + 双语译文" },
];

/** 读取旧版独立 key 中的配置（仅迁移用，读不到返回 null） */
export function readLegacyFloatingSettings(): Partial<FloatingLyricSettings> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LEGACY_FLOATING_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FloatingLyricSettings>;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}
