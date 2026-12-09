import { NextResponse } from "next/server";
import { isDenied, requireAdmin } from "@/lib/adminGuard";
import { listUsers } from "@/lib/adminUsers";
import { ensureSchemaReady } from "@/lib/ensureSchema";

/** GET /api/admin/users?search=&status=&role=&page=&pageSize= */
export async function GET(request: Request) {
  await ensureSchemaReady();
  const actor = await requireAdmin(request);
  if (isDenied(actor)) return actor;

  const url = new URL(request.url);
  const data = await listUsers({
    search: url.searchParams.get("search") || undefined,
    status: url.searchParams.get("status") || undefined,
    role: url.searchParams.get("role") || undefined,
    page: Number(url.searchParams.get("page")) || 1,
    pageSize: Number(url.searchParams.get("pageSize")) || 20,
  });
  return NextResponse.json({ success: true, data });
}
