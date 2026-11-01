/**
 * LX 脚本返回值 → 音频直链
 * ------------------------------------------------------------------
 * 单独成文件的原因：这是纯函数、零依赖，可以被 Node 直接加载做单测。
 * 放在 clientLxHost 里就只能跟着 Worker 与路径别名一起被拖进浏览器环境。
 *
 * 脚本返回值形态千奇百怪：裸 URL 字符串、{url}、{data:{url}}、JSON 字符串……
 * 提取逻辑出错等于解析功能整体失效，所以必须能被测试覆盖。
 */

/** 递归找 URL：深度上限 3 层，够覆盖实际见过的嵌套层级 */
function findUrl(value: unknown, depth = 0): string {
  if (depth > 3 || value == null) return "";

  if (typeof value === "string") {
    const text = value.trim();
    if (/^(?:https?:)?\/\//i.test(text)) return text;
    // 脚本有时把整个 JSON 当字符串返回
    if (/^[{[]/.test(text)) {
      try {
        return findUrl(JSON.parse(text), depth + 1);
      } catch {
        return "";
      }
    }
    return "";
  }

  if (typeof value !== "object") return "";
  const obj = value as Record<string, unknown>;

  for (const key of ["url", "playUrl", "play_url", "musicUrl", "src", "link"]) {
    const candidate = obj[key];
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  if (typeof obj.data === "string" && /^(?:https?:)?\/\//i.test(obj.data.trim())) {
    return obj.data.trim();
  }
  for (const key of ["data", "body", "result"]) {
    const nested = findUrl(obj[key], depth + 1);
    if (nested) return nested;
  }
  return "";
}

/**
 * 从脚本返回值里取出可播放直链，并挡掉伪直链。
 * 取不到或不合法时抛出带原因的错误，调用方据此决定是否走公开通道兜底。
 */
export function extractClientUrl(raw: unknown): string {
  let url = findUrl(raw);
  if (url.startsWith("//")) url = `https:${url}`;

  if (!url) {
    const summary =
      raw == null
        ? String(raw)
        : typeof raw === "string"
        ? raw.slice(0, 100)
        : JSON.stringify(raw).slice(0, 160);
    throw new Error(`音源未返回音频直链（返回值：${summary || "空"}）`);
  }
  if (!/^https?:\/\//i.test(url) || url.length > 2048) {
    throw new Error(`音源返回的地址不合法：${url.slice(0, 160)}`);
  }
  // 302 到 404 页的「直链」喂给播放器会得到 MEDIA_ERR_SRC_NOT_SUPPORTED，
  // 报错信息里完全看不出是版权问题，所以在这里就拦掉
  if (/music\.163\.com\/404/i.test(url) || /\/404(\?|$)/.test(url)) {
    throw new Error("歌曲在当前源无可用播放权限（重定向到了 404 页）");
  }
  // http 直链在 https 页面会被 Mixed Content 拦掉，统一升级
  if (url.startsWith("http://")) url = `https://${url.slice(7)}`;

  return url;
}
