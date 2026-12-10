import { NextResponse } from "next/server";
import { count, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { customSources, users } from "@/db/schema";
import { isDenied, requireAdmin } from "@/lib/adminGuard";
import { ensureSchemaReady } from "@/lib/ensureSchema";
import { isPublicRegistrationEnabled, setPublicRegistrationEnabled } from "@/lib/systemSettings";
import { writeAdminAudit } from "@/lib/adminUsers";
import { circuitSummary, healthDimensions, healthSummary, healthTrend, resetHealthCircuit } from "@/lib/healthEvents";

/** P2 系统面板：数据库、用户、音源和部署注册策略。 */
export async function GET(request: Request) {
  await ensureSchemaReady();
  const actor = await requireAdmin(request);
  if (isDenied(actor)) return actor;
  const started = Date.now();
  let dbOk = false;
  try { await db.execute(sql`select 1`); dbOk = true; } catch { dbOk = false; }
  const [usersRow] = await db.select({ value: count() }).from(users);
  const [sourcesRow] = await db.select({ value: count() }).from(customSources);
  const [enabledSourcesRow] = await db.select({ value: count() }).from(customSources).where(eq(customSources.enabled, true));
  return NextResponse.json({
    success: true,
    data: {
      database: { ok: dbOk, latencyMs: Date.now() - started },
      users: { total: Number(usersRow?.value ?? 0) },
      sources: { total: Number(sourcesRow?.value ?? 0), enabled: Number(enabledSourcesRow?.value ?? 0) },
      registration: { enabled: await isPublicRegistrationEnabled(), controlledBy: "system_settings.public_registration_enabled", requiresRestart: false },
      runtime: { nodeEnv: process.env.NODE_ENV || "unknown", port: process.env.PORT || "3000" },
      health: { windowHours: 24, endpoints: await healthSummary(), dimensions: await healthDimensions(), trend7d: await healthTrend(7), trend30d: await healthTrend(30), circuits: circuitSummary() },
    },
  });
}

export async function POST(request: Request) {
  await ensureSchemaReady();
  const actor = await requireAdmin(request);
  if (isDenied(actor)) return actor;
  let body: Record<string, unknown> = {};
  try { body = (await request.json()) ?? {}; } catch { return NextResponse.json({ success: false, error: "请求参数无效" }, { status: 400 }); }
  if (body.action === "recoverCircuit") {
    const endpointId = String(body.endpointId || "");
    if (!endpointId) return NextResponse.json({ success: false, error: "缺少 endpointId" }, { status: 400 });
    const recovered = resetHealthCircuit(endpointId);
    await writeAdminAudit(actor.id, "system.circuit_recover", null, { endpointId, recovered });
    return NextResponse.json({ success: true, data: { endpointId, recovered }, message: recovered ? "已手动恢复端点" : "端点没有活动熔断状态" });
  }
  if (body.action !== "setRegistration") return NextResponse.json({ success: false, error: "未知操作" }, { status: 400 });
  if (typeof body.enabled !== "boolean") return NextResponse.json({ success: false, error: "enabled 必须是布尔值" }, { status: 400 });
  await setPublicRegistrationEnabled(body.enabled);
  await writeAdminAudit(actor.id, "system.registration", null, { enabled: body.enabled });
  return NextResponse.json({ success: true, data: { enabled: body.enabled }, message: body.enabled ? "已开放公网注册" : "已关闭公网注册" });
}
