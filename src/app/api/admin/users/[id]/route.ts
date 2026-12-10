import { NextResponse } from "next/server";
import { isDenied, requireAdmin } from "@/lib/adminGuard";
import { getUserDetail } from "@/lib/adminUsers";
import { ensureSchemaReady } from "@/lib/ensureSchema";

/** GET /api/admin/users/:id —— 用户详情与资产统计 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  await ensureSchemaReady();
  const actor = await requireAdmin(request);
  if (isDenied(actor)) return actor;

  const { id } = await params;
  const userId = Number(id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return NextResponse.json({ success: false, error: "无效的用户 ID" }, { status: 400 });
  }
  const data = await getUserDetail(userId);
  if (!data) {
    return NextResponse.json({ success: false, error: "目标用户不存在" }, { status: 404 });
  }
  return NextResponse.json({ success: true, data });
}
