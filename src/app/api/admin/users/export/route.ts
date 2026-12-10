import { isDenied, requireAdmin } from "@/lib/adminGuard";
import { listUsers } from "@/lib/adminUsers";
import { ensureSchemaReady } from "@/lib/ensureSchema";

const csv = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;

/** P1：导出当前筛选结果为 CSV，不包含任何密码/密保/凭证字段。 */
export async function GET(request: Request) {
  await ensureSchemaReady();
  const actor = await requireAdmin(request);
  if (isDenied(actor)) return actor;
  const url = new URL(request.url);
  const data = await listUsers({
    search: url.searchParams.get("search") || undefined,
    status: url.searchParams.get("status") || undefined,
    role: url.searchParams.get("role") || undefined,
    page: 1,
    pageSize: 100,
  });
  const rows = [
    ["id", "username", "displayName", "role", "status", "createdAt", "lastLoginAt", "recoveryCodesRemaining", "hasSecurityQuestion"],
    ...data.items.map((item) => [item.id, item.username, item.displayName, item.isAdmin ? "admin" : "user", item.status, item.createdAt, item.lastLoginAt, item.recoveryCodesRemaining, item.hasSecurityQuestion]),
  ];
  return new Response(`\ufeff${rows.map((row) => row.map(csv).join(",")).join("\r\n")}\r\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="music-holo-users-${Date.now()}.csv"`,
      "cache-control": "no-store",
    },
  });
}
