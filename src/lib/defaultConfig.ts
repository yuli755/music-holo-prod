/**
 * Music Holo · 默认初始化配置清单（唯一事实来源）
 * ==================================================================
 * 为什么需要它
 * ------------------------------------------------------------------
 * 修复前，全站默认值散落在十几个文件里：客户端偏好写在 settings.ts、
 * 浮窗外观写在 floatingLyric.ts、管理员账号与端口写在 seedAdmin.ts /
 * docker-compose.yml、内置音源写在 defaultScripts.ts。任何一次「重装」
 * 或「换机」都无法回答一个问题：**这套系统默认应该长什么样？**
 *
 * 本文件把「全新环境的初始状态」集中成一份可读、可导出、可测试的清单：
 *   - 客户端：PersistedSettings 的全量默认值（含舞台与浮窗子对象）
 *   - 服务端：环境变量默认值（端口 / 管理员 / 令牌 / 出网代理）
 *   - 数据源：内置音源与目录平台
 *
 * 依赖方向是**单向**的：本文件不 import 任何运行时模块（只有 type-only
 * import，编译后完全消失），而 settings.ts / floatingLyric.ts / seedAdmin.ts
 * 反过来从这里取值。这样：
 *   1. 不会产生循环依赖（settings ↔ defaultConfig 互相 import 会死结）；
 *   2. 「默认值只写一遍」——改这里就等于改了全站初始状态，不会漂移。
 *
 * 不变式（由 tests/defaultConfig.test.mjs 守护）：
 *   1. DEFAULT_SETTINGS 与本清单的 client 深度相等；
 *   2. DEFAULT_FLOATING_SETTINGS 与本清单的 floating 深度相等；
 *   3. seedAdmin 的回退值与本清单的 server 深度相等。
 */

/* ------------------------------------------------------------------ */
/* 类型（type-only import：编译后无运行时代码，无循环依赖）              */
/* ------------------------------------------------------------------ */

import type { PersistedSettings } from "./settings.ts";
import type { FloatingLyricSettings } from "./floatingLyric.ts";

/** 服务端默认配置（与 docker-compose.yml / seedAdmin.ts 的回退值同源） */
export interface ServerDefaults {
  /** 宿主机对外映射端口（容器内固定 3000） */
  port: number;
  /** 数据库名 */
  databaseName: string;
  /** 超级管理员账号（同名账号已存在时不会被覆盖） */
  adminUsername: string;
  /**
   * 超级管理员初始口令 —— **刻意不存在**。
   *
   * 为什么清单里不留口令字段：
   *   1) 本清单会被 serializeDefaultConfig() 导出成 JSON 文件下发到浏览器，
   *      任何写死的口令都会随文件公开；
   *   2) 内置口令一旦公开，管理员账号被误删重建时，任何人都能用它登录。
   *
   * 现在的约定：口令只来自环境变量 ADMIN_PASSWORD；未配置时由
   * src/lib/seedAdmin.ts 在**首次建号那一刻随机生成**并打印到容器日志，
   * 永不出现在代码、清单或导出文件里。
   */
  adminPassword?: string;
  /** 超级管理员显示名 */
  adminDisplayName: string;
  /** 音源脚本写接口令牌（留空 = 开发模式放行） */
  adminToken: string;
  /** 容器出网中继地址（宿主机 net-relay） */
  egressRelay: string;
  /** 出网中继目标主机白名单后缀 */
  egressAllowlist: string[];
}

/** 内置数据源默认值 */
export interface SourceDefaults {
  /** 内置音源脚本名 */
  builtinName: string;
  /** 内置音源脚本版本 */
  builtinVersion: string;
  /** 目录平台（已接入真实公开目录的平台 id） */
  catalogPlatforms: string[];
}

/** 完整默认配置清单 */
export interface DefaultConfig {
  /** 客户端偏好（localStorage 持久化的部分） */
  client: PersistedSettings;
  /** 悬浮歌词外观与保活（PersistedSettings.floating 的展开副本） */
  floating: FloatingLyricSettings;
  /** 服务端与环境变量 */
  server: ServerDefaults;
  /** 内置数据源 */
  source: SourceDefaults;
}

/* ------------------------------------------------------------------ */
/* 服务端默认值                                                        */
/* ------------------------------------------------------------------ */

export const DEFAULT_SERVER_CONFIG: ServerDefaults = {
  port: 3001,
  databaseName: "music_holo",
  adminUsername: "admin",
  adminDisplayName: "超级管理员",
  adminToken: "Holo_Admin_Secret_Token_98a76d54fe3210",
  egressRelay: "host.docker.internal:8890",
  egressAllowlist: [
    "music.163.com",
    "music.126.net",
    "126.net",
    "y.qq.com",
    "qq.com",
    "gtimg.cn",
    "qpic.cn",
    "kugou.com",
    "kuwo.cn",
    "kwcdn.kuwo.cn",
    "migu.cn",
    "xinghai.world",
    "zddyr.top",
    "kxwa.top",
    "gdstudio.xyz",
  ],
};

/* ------------------------------------------------------------------ */
/* 数据源默认值                                                        */
/* ------------------------------------------------------------------ */

export const DEFAULT_SOURCE_CONFIG: SourceDefaults = {
  builtinName: "Holo 多通道高可用直链源",
  builtinVersion: "3.0.0",
  catalogPlatforms: ["netease", "qq", "kugou", "kuwo"],
};

/* ------------------------------------------------------------------ */
/* 客户端默认值                                                        */
/* ------------------------------------------------------------------ */

/**
 * 客户端偏好默认值（不含 floating 子对象——它由 floatingLyric.ts 定义，
 * 那里再从本清单取，避免同一份字面量写两遍）。
 *
 * 刻意写成**完整字面量**而非引用其它模块的常量：若直接复用
 * DEFAULT_SETTINGS，本清单就与被校验对象共享引用，任何就地修改都会让
 * 「默认值」失真，校验随之失去意义。重复一次字面量换来「清单是快照、
 * 不是别名」的硬保证。
 *
 * 取值基准（2026-11-08）：以管理员「清风」线上勾选的配置为出厂值，
 * 经人工核对后固化——主题深空棱镜 / 音质 atmos / 满音量 / 舞台特大字号 /
 * 动效 1.4x / 浮窗智能换行开、描边关。stageBgDataUrl 刻意留空：
 * 自定义壁纸属于个人数据（dataURL 不进源码），全新安装跟随所选场景背景。
 */
export const DEFAULT_CLIENT_CONFIG = {
  /* --- 主题外观 --- */
  visualTheme: "prism",
  /** 明暗外观：跟随系统。显式 light/dark 由用户在设置里锁定 */
  colorScheme: "system",
  stageScene: "auto",
  motionTier: "on",
  stageLyricSize: 3,
  stageShowTranslation: true,
  stageWordFlow: true,
  stageLyricWave: true,
  stageAnimSpeed: 1.4,
  stageBgDataUrl: "",
  stageBgMotion: true,
  /* --- 动态背景模型（22 号稿）：默认时光机；上传照片后自动切动态照片 --- */
  stageBgMode: "timemachine",
  stageBgPreset: "breathe",
  stageBgIntensity: 0.6,
  stageBgSpeed: 1,
  stageBgLight: true,
  stageBgParticles: true,
  stageBgFocusX: 50,
  stageBgFocusY: 50,
  stageBgContinueWhenPaused: true,
  lyricSceneColor: true,
  lyricSceneForm: true,
  stageLyricColorKey: "scene",
  stageLyricFont: "",

  /* --- 播放 --- */
  strategy: "auto",
  quality: "atmos",
  autoQuality: true,
  volume: 1,
  playMode: "order",
  playbackRate: 1,
  eqPreset: "flat",
  autoContinue: true,

  /* --- 音源与解析 --- */
  autoTrustSources: true,
  publicFallback: true,

  /* --- 歌词 / 浮窗 --- */
  floatingLyric: false,

  /* --- 资料 --- */
  nickname: "音乐旅人",

  /* --- 安卓壳启动地址（网页版恒为空串 = 同源） --- */
  serverUrl: "",
} as const satisfies Omit<PersistedSettings, "floating">;

/* ------------------------------------------------------------------ */
/* 悬浮歌词默认值                                                      */
/* ------------------------------------------------------------------ */

/**
 * 悬浮歌词默认值（快照副本，理由同 DEFAULT_CLIENT_CONFIG）。
 */
export const DEFAULT_FLOATING_CONFIG = {
  fontSize: 22,
  fontFamily: "rounded",
  color: "cyan",
  bgStyle: "transparent",
  mode: "dual",
  opacity: 0,
  locked: false,
  wordWrap: true,
  textStroke: false,
  wordFlow: true,
  lineFade: true,
  depthOfField: true,
  idleFade: true,
  docPip: true,
  autoPip: true,
  mediaLyric: true,
  mobileKeepAlive: true,
  overlayLyric: false,
  overlayAlpha: 100,
  overlayBg: 0,
  overlayLock: false,
  overlayControls: false,
  mediaLyricLines: 2,
  autoSkipSec: 30,
  sceneFx: true,
} as const satisfies FloatingLyricSettings;

/* ------------------------------------------------------------------ */
/* 组装                                                                */
/* ------------------------------------------------------------------ */

/** 完整默认配置清单 */
export const DEFAULT_CONFIG: DefaultConfig = {
  client: {
    ...DEFAULT_CLIENT_CONFIG,
    floating: { ...DEFAULT_FLOATING_CONFIG },
  },
  floating: { ...DEFAULT_FLOATING_CONFIG },
  server: { ...DEFAULT_SERVER_CONFIG },
  source: { ...DEFAULT_SOURCE_CONFIG },
};

/**
 * 生成一份全新的默认配置（深拷贝）。
 *
 * 调用方拿到的必须是可随意改动的副本 —— 直接返回 DEFAULT_CONFIG 会让
 * 某个调用方的就地修改污染全局默认值，进而影响后续所有「新环境初始化」。
 */
export function createDefaultConfig(): DefaultConfig {
  return {
    client: { ...DEFAULT_CLIENT_CONFIG, floating: { ...DEFAULT_FLOATING_CONFIG } },
    floating: { ...DEFAULT_FLOATING_CONFIG },
    server: { ...DEFAULT_SERVER_CONFIG, egressAllowlist: [...DEFAULT_SERVER_CONFIG.egressAllowlist] },
    source: { ...DEFAULT_SOURCE_CONFIG, catalogPlatforms: [...DEFAULT_SOURCE_CONFIG.catalogPlatforms] },
  };
}

/**
 * 把默认清单序列化成可导出的 JSON 文本（设置中心「导出默认配置」用）。
 */
export function serializeDefaultConfig(): string {
  return JSON.stringify(DEFAULT_CONFIG, null, 2);
}
