import { NextResponse } from "next/server";
import { CATALOG_PLATFORMS, PLATFORM_ADAPTERS } from "@/lib/adapters";

/**
 * 单一搜索入口适配多个平台目录：
 * - platform=all：并行查询所有已接入真实公开目录的平台
 * - platform=netease/qq/kugou：仅查询指定平台
 * 未接入真实目录的平台如实返回空结果与原因，绝不返回伪造曲目。
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const keyword = (searchParams.get("keyword") || "").trim();
  const platform = searchParams.get("platform") || "all";
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const pageSize = Math.min(30, Math.max(1, parseInt(searchParams.get("pageSize") || "12", 10)));

  if (!keyword) {
    return NextResponse.json({ success: false, error: "搜索关键词不能为空" }, { status: 400 });
  }

  const targets = platform === "all" ? CATALOG_PLATFORMS : [platform];
  const settled = await Promise.allSettled(
    targets.map(async (id) => {
      const adapter = PLATFORM_ADAPTERS[id];
      if (!adapter) throw new Error(`不支持的平台: ${id}`);
      return { id, tracks: await adapter.search(keyword, page, pageSize) };
    })
  );

  const data: any[] = [];
  const counts: Record<string, number> = {};
  const errors: Record<string, string> = {};
  settled.forEach((r, i) => {
    const id = targets[i];
    if (r.status === "fulfilled") {
      counts[id] = r.value.tracks.length;
      data.push(...r.value.tracks);
    } else {
      counts[id] = 0;
      errors[id] = r.reason instanceof Error ? r.reason.message : String(r.reason);
    }
  });

  return NextResponse.json({
    success: true,
    platform,
    keyword,
    total: data.length,
    counts,
    errors,
    data,
  });
}
