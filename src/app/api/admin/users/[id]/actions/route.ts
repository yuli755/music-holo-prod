import { NextResponse } from "next/server";
import { isDenied, requireAdmin } from "@/lib/adminGuard";
import {
  AdminActionError,
  performAdminAction,
  type AdminActionPayload,
} from "@/lib/adminUsers";
import { ensureSchemaReady } from "@/lib/ensureSchema";
import type { AdminAction } from "@/lib/adminPolicy";

const ACTIONS: AdminAction[] = [
  "setPassword",
  "disable",
  "enable",
  "forceLogout",
  "promote",
  "demote",
  "delete",
  "createResetLink",
];

/** POST /api/admin/users/:id/actions —— 管理动作分发 */
export async function POST(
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

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) ?? {};
  } catch {
    return NextResponse.json({ success: false, error: "请求参数无效" }, { status: 400 });
  }
  const action = String(body.action || "") as AdminAction;
  if (!ACTIONS.includes(action)) {
    return NextResponse.json({ success: false, error: "未知操作" }, { status: 400 });
  }

  const payload: AdminActionPayload = {
    reauthPassword: typeof body.reauthPassword === "string" ? body.reauthPassword : "",
    newPassword: typeof body.newPassword === "string" ? body.newPassword : "",
    reason: typeof body.reason === "string" ? body.reason : "",
    until: typeof body.until === "string" ? body.until : null,
  };

  try {
    const result = await performAdminAction(actor, userId, action, payload);
    let data = result.data;
    if (action === "createResetLink" && data?.token) {
      const origin = new URL(request.url).origin;
      data = {
        ...data,
        url: `${origin}/?passwordReset=${encodeURIComponent(String(data.token))}`,
      };
      delete data.token;
    }
    return NextResponse.json({ success: true, message: result.message, data });
  } catch (error) {
    if (error instanceof AdminActionError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status },
      );
    }
    console.error("[Admin Action Error]", error);
    return NextResponse.json(
      { success: false, error: "管理操作执行失败，请稍后重试" },
      { status: 500 },
    );
  }
}
