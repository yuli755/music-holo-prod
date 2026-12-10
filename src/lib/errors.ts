/**
 * Music Holo · 统一异常处理
 * ------------------------------------------------------------------
 * 全站错误的唯一建模方式：错误码 → 可读标题 → 可执行建议。
 * 服务端与客户端共用，杜绝裸 Error 字符串散落各处。
 */

export const ERROR_CODE = {
  /** 音源脚本返回了空/非法地址 */
  NO_AUDIO_URL: "NO_AUDIO_URL",
  /** 上游解析服务不可达或超时 */
  UPSTREAM_UNAVAILABLE: "UPSTREAM_UNAVAILABLE",
  /** 缺少平台原生 ID */
  MISSING_NATIVE_ID: "MISSING_NATIVE_ID",
  /** 当前音源不支持该平台 */
  UNSUPPORTED_PLATFORM: "UNSUPPORTED_PLATFORM",
  /** 没有已授权且支持该平台的音源 */
  NO_AUTHORIZED_SOURCE: "NO_AUTHORIZED_SOURCE",
  /** 曲目身份校验不通过（ID 与标题不符） */
  ID_MISMATCH: "ID_MISMATCH",
  /** 脚本自身执行异常 */
  SOURCE_ERROR: "SOURCE_ERROR",
  /** 平台目录接口不可用 */
  CATALOG_UNAVAILABLE: "CATALOG_UNAVAILABLE",
  /** 网络层失败 */
  NETWORK_ERROR: "NETWORK_ERROR",
  /** 需要登录（后端 401 AUTH_REQUIRED；未登录点心形等操作时必须引导登录而非「未知错误」） */
  AUTH_REQUIRED: "AUTH_REQUIRED",
  /** 未归类 */
  UNKNOWN: "UNKNOWN",
} as const;

export type ErrorCode = (typeof ERROR_CODE)[keyof typeof ERROR_CODE];

interface ErrorMeta {
  title: string;
  tone: "danger" | "warning" | "info";
  suggestions: string[];
}

/** 错误码 → 展示元信息字典 */
export const ERROR_META: Record<ErrorCode, ErrorMeta> = {
  NO_AUDIO_URL: {
    title: "音源未返回可播放地址",
    tone: "danger",
    suggestions: [
      "该曲目可能无版权、需要登录，或解析服务器未返回直链",
      "尝试切换到 128k 音质后重试",
      "在音源中枢导入其他 LX 音源",
    ],
  },
  UPSTREAM_UNAVAILABLE: {
    title: "解析服务器不可达",
    tone: "warning",
    suggestions: [
      "音源脚本运行正常，但其依赖的第三方服务当前超时或离线",
      "切换「智能路由」让系统自动尝试其他音源",
      "稍后重试，或更换音源脚本",
    ],
  },
  MISSING_NATIVE_ID: {
    title: "平台原生 ID 不完整",
    tone: "warning",
    suggestions: ["请重新从平台实时搜索结果中选择该曲目", "避免使用历史缓存中的旧条目"],
  },
  UNSUPPORTED_PLATFORM: {
    title: "当前音源不支持该平台",
    tone: "info",
    suggestions: ["切换到声明支持该平台的音源", "或启用「智能路由」自动匹配"],
  },
  NO_AUTHORIZED_SOURCE: {
    title: "没有可用的已授权音源",
    tone: "info",
    suggestions: ["打开音源中枢，从 URL 或本地文件导入 LX 音源", "导入后会自动授权生效"],
  },
  ID_MISMATCH: {
    title: "曲目身份校验未通过",
    tone: "danger",
    suggestions: [
      "该条目的平台 ID 与标题不符（多为旧版缓存脏数据）",
      "请重新搜索该歌曲并从实时结果中选择",
    ],
  },
  SOURCE_ERROR: {
    title: "音源脚本执行异常",
    tone: "danger",
    suggestions: ["在音源中枢的试听台中测试该脚本", "检查脚本是否符合 LX 自定义源协议"],
  },
  CATALOG_UNAVAILABLE: {
    title: "平台目录接口不可用",
    tone: "warning",
    suggestions: ["该平台公开接口需要签名鉴权，暂未接入", "可切换到网易云 / QQ / 酷狗 / 酷我"],
  },
  NETWORK_ERROR: {
    title: "网络请求失败",
    tone: "warning",
    suggestions: ["检查网络连接后重试"],
  },
  AUTH_REQUIRED: {
    title: "需要登录",
    tone: "info",
    suggestions: ["登录后即可收藏歌曲、查看播放历史与个人歌单"],
  },
  UNKNOWN: {
    title: "未知错误",
    tone: "danger",
    suggestions: ["请重试，或在音源中枢查看诊断详情"],
  },
};

/** 规范化错误对象 */
export interface AppError {
  code: ErrorCode;
  /** 原始错误信息（用于诊断面板） */
  detail: string;
  title: string;
  tone: ErrorMeta["tone"];
  suggestions: string[];
  /**
   * 解析过程中每条通道的尝试记录（仅解析失败时有）。
   *
   * 这是「一键诊断」的数据基础：用户点播放失败后能直接看到
   * 试过哪些音源/通道、各自怎么失败的，而不需要他描述现象。
   */
  attempts?: Array<{
    sourceName: string;
    quality?: string | null;
    success: boolean;
    error?: string;
    ms?: number;
  }>;
  /** 跨平台匹配结果（匹配到哪首、或为什么没匹配） */
  matchNote?: string;
}

/** 从任意 message 推断错误码（服务端与客户端共用的唯一推断逻辑） */
export function inferErrorCode(message: string): ErrorCode {
  const m = message || "";
  // 必须放最前：后端 401 的文案会被后面的 HTTP 4xx / 通用规则抢先误判
  if (/需要登录|请先登录|AUTH_REQUIRED/.test(m)) return ERROR_CODE.AUTH_REQUIRED;
  if (/身份校验|ID_MISMATCH|与所选.*不符/.test(m)) return ERROR_CODE.ID_MISMATCH;
  if (/不支持|未提供|未声明/.test(m)) return ERROR_CODE.UNSUPPORTED_PLATFORM;
  if (/没有.*授权|NO_AUTHORIZED/.test(m)) return ERROR_CODE.NO_AUTHORIZED_SOURCE;
  if (/原生 ID|songmid|hash|copyrightId/i.test(m)) return ERROR_CODE.MISSING_NATIVE_ID;
  if (/HTTP 5\d\d|超时|timeout|fetch failed|ECONN|ENOTFOUND|不可达|熔断/i.test(m))
    return ERROR_CODE.UPSTREAM_UNAVAILABLE;
  if (/HTTP 4\d\d|无版权|未返回|返回值|探针|直链.*失效|无法解码|无法播放/.test(m))
    return ERROR_CODE.NO_AUDIO_URL;
  if (/目录|catalog|签名鉴权/.test(m)) return ERROR_CODE.CATALOG_UNAVAILABLE;
  if (/网络|network/i.test(m)) return ERROR_CODE.NETWORK_ERROR;
  if (/脚本|script/i.test(m)) return ERROR_CODE.SOURCE_ERROR;
  return ERROR_CODE.UNKNOWN;
}

/** 把任意异常规范化为 AppError */
export function toAppError(input: unknown, fallbackCode?: ErrorCode): AppError {
  const detail =
    input instanceof Error
      ? input.message
      : typeof input === "string"
      ? input
      : typeof input === "object" && input !== null && "error" in input
      ? String((input as { error: unknown }).error)
      : String(input);

  const explicit =
    typeof input === "object" && input !== null && "code" in input
      ? ((input as { code: unknown }).code as ErrorCode)
      : undefined;

  const code =
    (explicit && explicit in ERROR_META ? explicit : undefined) ??
    fallbackCode ??
    inferErrorCode(detail);

  const meta = ERROR_META[code] ?? ERROR_META.UNKNOWN;
  // 人性化兜底：后端业务错误多是可读中文（"无法识别歌单…"），归类成 UNKNOWN 时
  // 与其展示「未知错误」把原文埋进详情，不如直接把原文当标题 —— 与收藏 401
  // 「未知错误」事故（UI 功能矩阵实测）同源的系统性修法。带显式 code 的错误不走这里。
  const title =
    code === ERROR_CODE.UNKNOWN && /[\u4e00-\u9fa5]/.test(detail) && detail.length <= 60
      ? detail
      : meta.title;
  return { code, detail, title, tone: meta.tone, suggestions: meta.suggestions };
}

/** 提取可读的人性化友好错误信息（过滤裸露的底层代码，如 Failed to fetch, Failed query 等） */
export const errMsg = (e: unknown): string => {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : String(e);
  if (!raw) return "操作遇到阻碍，请稍后重试";
  if (/Failed to fetch|NetworkError|load failed/i.test(raw)) {
    return "网络连接中断或服务暂不可达，请检查网络后重试";
  }
  if (/Failed query|column .* does not exist|relation .* does not exist/i.test(raw)) {
    return "系统服务升级中，请稍后刷新重试";
  }
  if (/AbortError|请求超时|timeout/i.test(raw)) {
    return "服务器响应较慢超时，请稍后重试";
  }
  return raw;
};
