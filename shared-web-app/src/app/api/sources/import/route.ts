import { NextResponse } from "next/server";
import { checkAdmin } from "@/lib/adminAuth";
import { parseScriptMeta } from "@/lib/scriptMeta";

const MAX_BYTES = 512 * 1024;

/**
 * 从远程 URL 导入音源脚本（服务端代理拉取，规避浏览器 CORS）
 * - 自动把 GitHub blob 页面地址转换为 raw 地址
 * - 支持 ghproxy 等代理前缀地址（原样请求）
 * 返回脚本原文与元信息；真正的 LX 初始化校验在 POST /api/sources 中完成。
 */
export async function POST(request: Request) {
  // 远程导入是音源注入链的一环，统一纳入管理员鉴权
  const denied = await checkAdmin(request);
  if (denied) return denied;
  try {
    const body = await request.json();
    let target = String(body?.url ?? "").trim();

    if (!/^https?:\/\//i.test(target)) {
      return NextResponse.json({ success: false, error: "请提供合法的 http(s) 脚本地址" }, { status: 400 });
    }

    const gh = target.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i);
    if (gh) target = `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3]}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let res: Response;
    try {
      res = await fetch(target, {
        signal: controller.signal,
        headers: {
          "User-Agent": "lx-music-desktop/2.0.0 MusicHolo",
          Accept: "text/javascript, application/javascript, text/plain, */*",
        },
        cache: "no-store",
        redirect: "follow",
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      return NextResponse.json(
        { success: false, error: `远程服务器返回 ${res.status} ${res.statusText}` },
        { status: 502 }
      );
    }

    const code = await res.text();
    if (code.trim().length < 20) {
      return NextResponse.json({ success: false, error: "脚本内容为空或过短，无法导入" }, { status: 422 });
    }
    if (Buffer.byteLength(code) > MAX_BYTES) {
      return NextResponse.json({ success: false, error: "脚本体积超过 512KB 限制" }, { status: 413 });
    }

    const meta = parseScriptMeta(code);
    const fileName = target.split("/").pop()?.split("?")[0] || "remote-source.js";

    return NextResponse.json({
      success: true,
      code,
      fileName,
      meta,
      size: Buffer.byteLength(code),
      resolvedUrl: target,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error && err.name === "AbortError"
        ? "远程地址请求超时 (15s)"
        : err instanceof Error
        ? err.message
        : "导入失败";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
