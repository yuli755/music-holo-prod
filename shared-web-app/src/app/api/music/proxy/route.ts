import { NextRequest, NextResponse } from "next/server";
import { clientKeyOf, rateLimit } from "@/lib/rateLimit";
import { fetchRetry } from "@/lib/httpRetry";

/**
 * 统一音频流同源代理
 * 解决三大痛点：
 * 1. Mixed Content：第三方直链为 http://，在 https 预览环境下被浏览器直接拦截阻断
 * 2. CORS / 防盗链：第三方音频 CDN 检查 Referer 或跨域头，导致浏览器端报 ERR_BLOCKED_BY_ORB 或 403
 * 3. 完整支持 Range 请求（HTTP 206 Partial Content），保证播放器进度条拖拽 Seek 顺畅
 *
 * 安全措施：
 * - IP 滑动窗口限流（60 次/分钟），防止被滥用为公网匿名中转
 * - SSRF 防护逐跳复检：redirect 改为 manual，每一跳都重新校验目标主机，
 *   杜绝「首跳合法 → 302 跳内网」的绕过手法
 */

const MAX_REDIRECTS = 3;

/** 私网 / 回环 / 链路本地 / 自代理递归 判定 */
function isBlockedTarget(rawUrl: string): boolean {
  if (!/^https?:\/\//i.test(rawUrl)) return true;
  if (/\/api\/music\/proxy/i.test(rawUrl)) return true;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host === "localhost" ||
      host.endsWith(".local") ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^169\.254\./.test(host) ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "[::1]"
    );
  } catch {
    return true;
  }
}

/** 按目标域名伪造 Referer，破除网易云 / QQ / 酷狗 CDN 防盗链 */
function fetchHeadersFor(url: string, rangeHeader: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    Accept: "*/*",
  };
  if (rangeHeader) headers.Range = rangeHeader;
  if (/music\.126\.net|163\.com/i.test(url)) headers.Referer = "https://music.163.com/";
  else if (/qq\.com|qpic\.cn/i.test(url)) headers.Referer = "https://y.qq.com/";
  else if (/kugou\.com/i.test(url)) headers.Referer = "https://www.kugou.com/";
  return headers;
}

export async function GET(request: NextRequest) {
  const targetUrl = request.nextUrl.searchParams.get("url");

  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    return new NextResponse("缺少有效音频 URL 参数", { status: 400 });
  }
  if (isBlockedTarget(targetUrl)) {
    return new NextResponse("拒绝代理该地址", { status: 403 });
  }

  // 限流：单 IP 每分钟 60 次（音频流单次请求即播放一首，正常使用远达不到）
  const rl = rateLimit(`proxy:${clientKeyOf(request)}`, 60, 60_000);
  if (!rl.ok) {
    return new NextResponse("请求过于频繁，请稍后再试", {
      status: 429,
      headers: { "Retry-After": String(rl.retryAfter) },
    });
  }

  // 严禁代理明显的网页地址
  if (/music\.163\.com\/404/i.test(targetUrl)) {
    return new NextResponse("音频源已失效（重定向至 404 页面）", { status: 404 });
  }

  const rangeHeader = request.headers.get("range");

  try {
    // manual 重定向：每一跳重新做 SSRF 校验，再按当跳域名伪造 Referer
    let currentUrl = targetUrl;
    let upstreamResponse: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS && !upstreamResponse; hop++) {
      if (isBlockedTarget(currentUrl)) {
        return new NextResponse("拒绝代理该地址（重定向目标含内网地址）", { status: 403 });
      }
      let lastErr: unknown = null;
      try {
        const res = await fetchRetry(
          currentUrl,
          {
            method: "GET",
            headers: fetchHeadersFor(currentUrl, rangeHeader),
            redirect: "manual",
            signal: AbortSignal.timeout(20000),
          },
          { label: "audio-stream", attempts: 3, baseDelayMs: 250 }
        );
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          if (location) {
            currentUrl = new URL(location, currentUrl).toString();
            res.body?.cancel().catch(() => {});
            continue; // 进入下一跳
          }
        }
        upstreamResponse = res;
      } catch (e) {
        lastErr = e;
      }
      if (!upstreamResponse && !lastErr && hop === MAX_REDIRECTS) {
        return new NextResponse("重定向次数超限", { status: 508 });
      }
    }
    if (!upstreamResponse) {
      return new NextResponse("音频流代理错误: 上游连接失败", { status: 502 });
    }

    const upstreamContentType = upstreamResponse.headers.get("content-type") || "";

    // 如果远端返回的是 HTML，说明并不是音频流（可能重定向到了错误页或登录页）
    if (/text\/html|text\/plain/i.test(upstreamContentType) && !/audio/i.test(upstreamContentType)) {
      return new NextResponse("远端返回了非音频页面，链接可能已过期或需登录", { status: 404 });
    }

    /**
     * Content-Type 归一化：部分音频 CDN 返回 application/octet-stream，
     * 某些浏览器的 <audio> 会因此判定格式不支持并抛 MEDIA_ERR_SRC_NOT_SUPPORTED(4)。
     * 依据直链扩展名回填准确的音频 MIME。
     */
    let contentType = upstreamContentType;
    if (!/^audio\//i.test(contentType)) {
      const path = currentUrl.split("?")[0].toLowerCase();
      if (path.endsWith(".flac")) contentType = "audio/flac";
      else if (path.endsWith(".m4a") || path.endsWith(".aac")) contentType = "audio/mp4";
      else if (path.endsWith(".ogg") || path.endsWith(".oga")) contentType = "audio/ogg";
      else if (path.endsWith(".wav")) contentType = "audio/wav";
      else contentType = "audio/mpeg";
    }

    const responseHeaders = new Headers();
    responseHeaders.set("Content-Type", contentType);
    responseHeaders.set("Accept-Ranges", "bytes");
    responseHeaders.set("Access-Control-Allow-Origin", "*");
    responseHeaders.set("Cache-Control", "public, max-age=86400");

    const contentLength = upstreamResponse.headers.get("content-length");
    if (contentLength) {
      responseHeaders.set("Content-Length", contentLength);
    }

    const contentRange = upstreamResponse.headers.get("content-range");
    if (contentRange) {
      responseHeaders.set("Content-Range", contentRange);
    }

    /**
     * 直播式流式响应：移动端后台保活的关键一环。
     * ------------------------------------------------------------------
     * 直链本身是「有效期只有几分钟的临时 URL」，不该被浏览器当作可长期缓存的文件；
     * 完整响应（200 全量）改成 no-store，并显式关闭中间层缓冲，
     * 保证数据一到就交给 <audio>，后台播放时不会因为「等整体加载」而卡顿或断流。
     * Range / 206 分片仍保留原状态码与 Content-Range，Seek 行为完全不受影响。
     */
    if (!contentRange) {
      responseHeaders.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    }
    responseHeaders.set("X-Accel-Buffering", "no");

    return new NextResponse(upstreamResponse.body, {
      status: upstreamResponse.status,
      headers: responseHeaders,
    });
  } catch (err: unknown) {
    return new NextResponse(`音频流代理错误: ${err instanceof Error ? err.message : "网络异常"}`, {
      status: 502,
    });
  }
}
