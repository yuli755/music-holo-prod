export interface RawPlatformTrack {
  id: string;                // e.g. "186016" or songmid "0039MnYb0qxYAc" or kugou hash
  platformId: 'netease' | 'qq' | 'kugou' | 'kuwo' | 'migu' | 'bilibili' | 'qs';
  name: string;
  artists: Array<{ id?: string; name: string }>;
  album?: { id?: string; name: string; picUrl?: string };
  duration?: number;         // in seconds
  picUrl?: string;
  nativeParams?: Record<string, any>; // songmid, hash, albumId, bvid, cid etc.
  /** 累计播放次数（仅播放历史/最爱听视图携带，用于列表内展示「听了多少次」） */
  playCount?: number;
}

export interface MusicInfo {
  id: string;
  platform: 'netease' | 'qq' | 'kugou' | 'kuwo' | 'migu' | 'bilibili' | 'qs';
  name: string;
  artist: string;
  album: string;
  duration: number;
  picUrl: string;
  nativeParams: {
    songmid?: string;
    hash?: string;
    albumId?: string;
    bvid?: string;
    cid?: string;
    copyrightId?: string;
    [key: string]: any;
  };
}

export interface ResolveAttempt {
  sourceId: number | null;
  sourceName: string;
  quality?: string | null;
  success: boolean;
  error?: string;
  /** 该次尝试实际耗时（ms），用于定位"解析为什么慢" */
  ms?: number;
}

export interface ResolvedAudioResult {
  url: string;
  quality?: string;
  requestedQuality?: string;
  sourceId?: number | null;
  sourceName?: string;
  lyric?: string;
  tlyric?: string;
  picUrl?: string;
  format?: string;
  engine?: 'lx' | 'legacy' | 'native' | 'public-direct' | 'cross-platform';
  /** 跨平台换源时实际播放的替代曲目信息 */
  substitute?: {
    platform: string;
    id: string;
    name: string;
    artist: string;
    score: number;
    reason: string;
  };
  attempts?: ResolveAttempt[];
  lxMusicInfo?: Record<string, unknown>;
  /** 通过探针校验的备选通道地址，供播放器媒体错误时容灾 */
  candidates?: Array<{ url: string; channel: string; quality: string }>;
  probed?: boolean;
  /** 官方曲目身份校验结果（网易云 song/detail） */
  verified?: { id: string; name: string; artist: string; duration: number } | null;
  contentType?: string;
  contentLength?: number;
}

export interface PlatformTab {
  id: 'netease' | 'qq' | 'kugou' | 'kuwo' | 'migu' | 'bilibili';
  name: string;
  nameEn: string;
  color: string;
  accent: string;
  icon: string;
  badge: string;
  description: string;
}

export interface CustomSourceScript {
  id: number;
  name: string;
  version: string;
  author: string;
  description: string;
  code: string;
  enabled: boolean;
  supportedPlatforms: string[];
  isBuiltin: boolean;
}

/** 逐字时间片：用于「随播放逐字颜色流转」的卡拉OK式染色 */
export interface LyricChar {
  /** 单个字符（含标点时也作为独立片，染色更连续） */
  ch: string;
  /** 该字开始发声的时间（秒） */
  start: number;
  /** 该字结束发声的时间（秒） */
  end: number;
}

export type LyricLoadState = "idle" | "loading" | "ready" | "empty" | "error";

export interface LyricLine {
  time: number; // in seconds
  text: string;
  translation?: string;
  /** 逐字时间轴（有 yrc 逐字歌词时精确，否则按行时长线性估算） */
  chars?: LyricChar[];
}

