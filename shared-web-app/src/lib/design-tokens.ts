/**
 * Music Holo · 设计令牌（Design Tokens）
 * ------------------------------------------------------------------
 * 全站唯一视觉真相来源。所有组件禁止硬编码色值/圆角/阴影/动效时长，
 * 一律引用本文件，确保风格统一、可主题化、可热替换。
 */

/** 语义色板（与 globals.css 的 CSS 变量一一对应） */
export const COLOR = {
  /** 主题主色（随全息主题切换） */
  primary: "var(--holo-red)",
  secondary: "var(--holo-secondary)",
  glow: "var(--holo-glow)",
  cyan: "var(--holo-cyan)",
  violet: "var(--holo-violet)",

  /** 文本层级 */
  textStrong: "#26283a",
  textBase: "#4a4d61",
  textMuted: "#8b8ea1",
  textFaint: "#a9acba",
  textOnDark: "#ffffff",

  /** 表面 */
  surface: "#ffffff",
  surfaceAlt: "#fafbff",
  surfaceSunken: "#f4f5fa",
  border: "#eceef5",
  borderStrong: "#dfe1eb",

  /** 状态 */
  success: "#12a594",
  warning: "#d98324",
  danger: "#dc3a56",
  info: "#4b7bec",
} as const;

/** 圆角阶梯 */
export const RADIUS = {
  xs: "rounded-md",
  sm: "rounded-lg",
  md: "rounded-xl",
  lg: "rounded-2xl",
  full: "rounded-full",
} as const;

/** 阴影阶梯 */
export const SHADOW = {
  none: "",
  sm: "shadow-[0_2px_8px_rgba(28,35,66,.05)]",
  md: "shadow-[0_8px_28px_rgba(28,35,66,.07)]",
  lg: "shadow-[0_16px_44px_rgba(28,35,66,.12)]",
  xl: "shadow-[0_24px_64px_rgba(32,25,67,.2)]",
  glow: "shadow-[0_6px_20px_color-mix(in_srgb,var(--holo-red)_28%,transparent)]",
} as const;

/** 间距阶梯（Tailwind gap/padding 语义别名） */
export const SPACE = {
  tight: "gap-1.5",
  base: "gap-2.5",
  loose: "gap-4",
  section: "gap-6",
} as const;

/** 动效时长与缓动 */
export const MOTION = {
  fast: "duration-150",
  base: "duration-200",
  slow: "duration-300",
  lazy: "duration-500",
  ease: "ease-[cubic-bezier(0.22,1,0.36,1)]",
} as const;

/** 字号语义（统一排版比例） */
export const TEXT = {
  caption: "text-[10px]",
  small: "text-[11px]",
  body: "text-[13px]",
  base: "text-sm",
  title: "text-base font-bold",
  heading: "text-lg font-bold tracking-tight",
  display: "text-2xl font-black tracking-tight",
} as const;

/** 层叠顺序（杜绝 z-index 冲突，集中管理） */
export const Z_INDEX = {
  base: 0,
  sticky: 40,
  playerBar: 45,
  floatingCard: 48,
  drawerMask: 55,
  drawer: 56,
  stage: 60,
  modal: 70,
  diagnostics: 75,
  toast: 85,
} as const;

/** 布局尺寸 */
export const LAYOUT = {
  maxWidth: "max-w-[1180px]",
  sidebarWidth: "278px",
  headerHeight: 68,
  playerHeightMobile: 116,
  playerHeightDesktop: 78,
} as const;
