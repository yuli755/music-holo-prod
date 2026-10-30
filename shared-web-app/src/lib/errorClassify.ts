/**
 * 错误归类（纯函数 · 零依赖）
 * ==================================================================
 * 把"任意被抛出的东西"归到 6 类，供四处共用：
 *   L1 全局兜底（errorTracker）、L2 组件边界（HoloErrorBoundary）、
 *   L3 分片加载失败（chunkLoad）、服务层传输错误提示。
 *
 * 与 `errors.ts` 的 `inferErrorCode` 分工不同：那一份服务**音频链路**的业务错误码，
 * 这一份服务**前端稳定性**的归类（超时 / 网络 / 鉴权 / 渲染 / 分片 / 其他），
 * 也就是「区分 timeout / network / auth 三类提示」的落点。
 *
 * 零依赖 + 纯函数 → 可直接被 node --experimental-strip-types 的测试 import。
 */
export type ErrorClass = "timeout" | "network" | "auth" | "chunk" | "render" | "other";

const TIMEOUT_RE = /超时|timeout|timed out|AbortError|request was aborted|deadline/i;
/** 分片加载失败的特征（webpack/turbopack + Next 生产产物措辞 + Next 静态 chunk 路径的资源加载失败） */
const CHUNK_RE =
  /(loading chunk|dynamically imported module|importing module|failed to fetch dynamically|ChunkLoadError|Static page generation error.*chunk|\/_next\/static\/[^\s]*\.js)/i;
const NETWORK_RE =
  /Failed to fetch|NetworkError|Network Error|net::|ERR_|load failed|ECONN|ENOTFOUND|EHOSTUNREACH|socket hang up|Connection (reset|refused)|navigator.onLine|离线|网络(连接)?(中断|失败|错误)/i;
const AUTH_RE = /需要登录|请先登录|登录已?过期|unauthori[sz]ed|AUTH_REQUIRED|HTTP 401|403|无权限|权限不足|forbidden/i;
/** React 渲染期错误的特征（ componentDidCatch 收到的多为这类） */
const RENDER_RE =
  /(Minified React error|React #\d+|render|rendering|hydrat|invariant|Cannot read propert|is not a function|undefined is not an object|of null|of undefined)/i;

/**
 * 从任意被抛出的值取可归类的文本。
 * 后端约定 `{ success:false, error:"…", code:"AUTH_REQUIRED" }` 这类结构化载荷，
 * 直接 String() 会得到 `[object Object]` 而丢光语义 —— 必须显式取出 error/code。
 */
function textOf(input: unknown): string {
  if (input instanceof Error) return `${input.name} ${input.message} ${input.constructor?.name ?? ""}`;
  if (typeof input === "string") return input;
  if (input && typeof input === "object") {
    const o = input as Record<string, unknown>;
    const parts: string[] = [];
    if (typeof o.code === "string") parts.push(o.code);
    if (typeof o.error === "string") parts.push(o.error);
    if (typeof o.message === "string") parts.push(o.message);
    if (parts.length) return parts.join(" ");
    try {
      return JSON.stringify(input) ?? String(input);
    } catch {
      return String(input);
    }
  }
  return String(input ?? "");
}

/** 归类一条错误。顺序有意义：分片 > 鉴权 > 超时 > 网络 > 渲染 */
export function classifyTransportError(input: unknown): ErrorClass {
  const text = textOf(input);
  if (!text || text === "undefined" || text === "null") return "other";
  if (CHUNK_RE.test(text)) return "chunk";
  if (AUTH_RE.test(text)) return "auth";
  if (TIMEOUT_RE.test(text)) return "timeout";
  if (NETWORK_RE.test(text)) return "network";
  if (RENDER_RE.test(text)) return "render";
  return "other";
}

/**
 * 是否值得整页重载一次。
 * 分片加载失败绝大多数是**部署后旧 HTML 引用了新产物里已不存在的 chunk**（或弱网半途中断），
 * 这类靠组件树内"重试"没救（模块根本拿不到），唯一自愈手段是重载拿新 HTML。
 * 但网络断线的 chunk 失败重载也没用，反而把用户从歌单页踢回首页 —— 所以排除 network 特征。
 */
export function shouldReloadOnChunkFailure(input: unknown, isOffline: boolean): boolean {
  if (isOffline) return false;
  return classifyTransportError(input) === "chunk";
}

/** 归类 → 面向用户的中文提示（不含堆栈、不含内部术语） */
export const ERROR_CLASS_HINT: Record<ErrorClass, string> = {
  timeout: "服务器响应较慢超时，稍后重试通常就好",
  network: "网络连接中断或服务不可达，请检查网络后重试",
  auth: "需要登录后使用",
  chunk: "页面资源加载失败（多为站点刚更新），刷新即可恢复",
  render: "界面渲染遇到意外错误",
  other: "操作遇到阻碍，请稍后重试",
};

/** 归类 → 建议动作（降级卡片上展示，保持与 errors.ts 的 suggestions 同风格） */
export const ERROR_CLASS_ADVICE: Record<ErrorClass, string[]> = {
  timeout: ["弱网或上游繁忙时可稍后重试", "播放中的音乐不受影响，由后台继续维持"],
  network: ["检查设备网络或代理设置", "恢复后点「重试」即可，无需整页刷新"],
  auth: ["登录后即可收藏、看历史与个人歌单"],
  chunk: ["刷新页面获取最新资源", "若反复失败，请清理浏览器缓存后重试"],
  render: ["点「重试」重新渲染该区域", "其它区域仍可正常使用"],
  other: ["请重试；若持续出现请联系管理员并提供排障码"],
};
