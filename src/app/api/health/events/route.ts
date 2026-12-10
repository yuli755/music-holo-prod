import { NextResponse } from "next/server";
import { recordHealthEvent } from "@/lib/healthEvents";

const str = (value: unknown, max = 40) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** 公开旁路健康上报：只接收有限字段，不需要管理员认证。 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    await recordHealthEvent({
      endpointId: str(body.endpointId, 160) || "unknown",
      scope: str(body.scope) || "channel",
      ok: body.ok === true,
      latencyMs: Number(body.latencyMs) || 0,
      status: Number(body.status) || undefined,
      error: typeof body.error === "string" ? body.error : undefined,
      platform: str(body.platform, 24) || undefined,
      quality: str(body.quality, 16) || undefined,
    });
  } catch {
    /* 健康上报不能影响播放 */
  }
  return NextResponse.json({ success: true });
}
