import { NextResponse } from "next/server";
import { PLATFORM_ADAPTERS } from "@/lib/adapters";

/**
 * 榜单（网易云式「排行榜」）
 * - ?platform=netease&list=1 → 该平台的官方榜单列表（飙升榜 / 新歌榜 / 原创榜 / 热歌榜 …）
 * - ?platform=netease&chartId=19723756 → 指定榜单的实时曲目
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const platform = searchParams.get("platform") || "netease";
  const chartId = searchParams.get("chartId") || undefined;
  const adapter = PLATFORM_ADAPTERS[platform];

  if (!adapter) {
    return NextResponse.json({ success: false, error: `不支持的平台: ${platform}` }, { status: 400 });
  }

  try {
    if (searchParams.get("list") === "1") {
      const charts = await adapter.getCharts();
      return NextResponse.json({ success: true, platform, charts });
    }
    const data = await adapter.getTopList(chartId);
    return NextResponse.json({ success: true, platform, chartId: chartId ?? null, data });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        success: false,
        platform,
        data: [],
        error: error instanceof Error ? error.message : "获取平台榜单失败",
      },
      { status: 502 }
    );
  }
}
