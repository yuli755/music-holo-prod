import { NextRequest, NextResponse } from "next/server";
import { fetchRetry } from "@/lib/httpRetry";

/**
 * 封面图代理 · /api/img?u=<encoded-url>
 * ------------------------------------------------------------------
 * 1. 域名白名单（仅放行各平台图床，防 SSRF）
 * 2. 统一 https，规避混合内容拦截
 * 3. 回写强缓存头：浏览器 / Next 优化器双层缓存，封面二次进入零请求
 */

const ALLOW_SUFFIXES = [
  ".music.126.net",
  ".126.net",
  ".netease.com",
  ".gtimg.cn",
  ".qpic.cn",
  ".qq.com",
  ".kugou.com",
  ".kuwo.cn",
  ".mgtv.com",
  ".migu.cn",
  ".migucloud.com",
  ".bilibili.com",
  ".hdslb.com",
  "images.unsplash.com",
  "picsum.photos",
];

const PRIVATE_HOSTS = /^(localhost|127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\]|\[f)/i;

function allowedHost(host: string): boolean {
  const h = host.toLowerCase();
  return ALLOW_SUFFIXES.some((s) => (s.startsWith(".") ? h.endsWith(s) : h === s));
}

export async function GET(req: NextRequest) {
  const raw = new URL(req.url).searchParams.get("u") || "";
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return new NextResponse("bad url", { status: 400 });
  }
  if (
    (target.protocol !== "https:" && target.protocol !== "http:") ||
    !allowedHost(target.hostname) ||
    PRIVATE_HOSTS.test(target.hostname)
  ) {
    return new NextResponse("forbidden host", { status: 403 });
  }
  target.protocol = "https:"; // 图床全部支持 https

  try {
    const upstream = await fetchRetry(
      target.toString(),
      {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
          referer: "https://music.163.com/",
        },
        signal: AbortSignal.timeout(8_000),
        cache: "force-cache",
      },
      { label: "img-proxy", attempts: 3, baseDelayMs: 250 }
    );
    if (!upstream.ok || !upstream.body) {
      return new NextResponse("upstream error", { status: 502 });
    }
    return new NextResponse(upstream.body, {
      headers: {
        "content-type": upstream.headers.get("content-type") || "image/jpeg",
        "cache-control": "public, max-age=604800, immutable",
        "access-control-allow-origin": "*",
      },
    });
  } catch {
    return new NextResponse("upstream timeout", { status: 504 });
  }
}
