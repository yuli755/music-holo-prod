import { NextResponse } from "next/server";
import { isDenied, requireAdmin } from "@/lib/adminGuard";
import { AdminActionError, performAdminAction } from "@/lib/adminUsers";
import { ensureSchemaReady } from "@/lib/ensureSchema";
import type { AdminAction } from "@/lib/adminPolicy";

/** P1：批量账号动作；高危动作仍逐账号执行并复用全部策略护栏。 */
export async function POST(request: Request) {
  await ensureSchemaReady();
  const actor = await requireAdmin(request);
  if (isDenied(actor)) return actor;
  let body: Record<string, unknown> = {};
  try { body = (await request.json()) ?? {}; } catch {
    return NextResponse.json({ success: false, error: "请求参数无效" }, { status: 400 });
  }
  const ids = Array.isArray(body.userIds)
    ? body.userIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)
    : [];
  const action = String(body.action || "") as AdminAction;
  if (!ids.length || !action) return NextResponse.json({ success: false, error: "缺少 userIds 或 action" }, { status: 400 });
  const results: Array<{ userId: number; ok: boolean; message?: string; error?: string }> = [];
  for (const userId of ids) {
    try {
      const result = await performAdminAction(actor, userId, action, {
        reauthPassword: typeof body.reauthPassword === "string" ? body.reauthPassword : "",
        newPassword: typeof body.newPassword === "string" ? body.newPassword : "",
        reason: typeof body.reason === "string" ? body.reason : "批量操作",
      });
      results.push({ userId, ok: true, message: result.message });
    } catch (error) {
      results.push({ userId, ok: false, error: error instanceof AdminActionError ? error.message : "操作失败" });
    }
  }
  return NextResponse.json({ success: results.some((item) => item.ok), data: { results } });
}
