import { NextResponse } from "next/server";
import { isDenied, requireAdmin } from "@/lib/adminGuard";
import { auditLogStats, listAuditLogs, purgeExpiredAuditLogs, writeAdminAudit } from "@/lib/adminUsers";
import { ensureSchemaReady } from "@/lib/ensureSchema";
import { verifyPassword } from "@/lib/session";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";

/** 审计生命周期管理：分页、筛选、统计、预览、手动清理和安全 CSV 导出。 */
export async function GET(request: Request) {
  await ensureSchemaReady();
  const actor = await requireAdmin(request);
  if (isDenied(actor)) return actor;
  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  const options = {
    page: Number(url.searchParams.get("page")) || 1,
    pageSize: Number(url.searchParams.get("pageSize")) || 30,
    action: url.searchParams.get("action") || undefined,
    adminUserId: Number(url.searchParams.get("adminUserId")) || undefined,
    targetUserId: Number(url.searchParams.get("targetUserId")) || undefined,
    from: url.searchParams.get("from") || undefined,
    to: url.searchParams.get("to") || undefined,
  };
  if (format === "csv") {
    const data = await listAuditLogs({ ...options, page: 1, pageSize: 10000 });
    const esc = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const rows = [["id", "createdAt", "adminUsername", "action", "targetUsername", "detail"], ...data.items.map((item) => [item.id, item.createdAt, item.adminUsername, item.action, item.targetUsername, JSON.stringify(item.detail || {})])];
    return new Response(`\ufeff${rows.map((row) => row.map(esc).join(",")).join("\r\n")}\r\n`, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="audit-${Date.now()}.csv"`, "cache-control": "no-store" } });
  }
  return NextResponse.json({ success: true, data: { ...(await listAuditLogs(options)), stats: await auditLogStats() } });
}

export async function POST(request: Request) {
  await ensureSchemaReady();
  const actor = await requireAdmin(request);
  if (isDenied(actor)) return actor;
  let body: Record<string, unknown> = {};
  try { body = (await request.json()) ?? {}; } catch { return NextResponse.json({ success: false, error: "请求参数无效" }, { status: 400 }); }
  const [admin] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, actor.id)).limit(1);
  if (!admin || !verifyPassword(String(body.reauthPassword || ""), admin.hash)) return NextResponse.json({ success: false, error: "请再次输入当前管理员密码" }, { status: 403 });
  if (body.action === "previewCleanup") return NextResponse.json({ success: true, data: await auditLogStats() });
  if (body.action === "purgeExpired") {
    const deleted = await purgeExpiredAuditLogs();
    return NextResponse.json({ success: true, data: { deleted }, message: `已清理 ${deleted} 条过期审计记录` });
  }
  return NextResponse.json({ success: false, error: "未知操作" }, { status: 400 });
}
