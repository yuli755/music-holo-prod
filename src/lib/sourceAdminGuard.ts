import { isAdminAuthError } from "./adminToken.ts";

/** 音源写接口统一校验 HTTP 状态和业务状态，避免删除等操作误报成功。 */
export interface SourceResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

export type SourceGuardOutcome =
  | { kind: "ok"; data: unknown }
  | { kind: "admin-auth"; message: string }
  | { kind: "business"; message: string };

const ADMIN_HINT = "需要管理员权限，请登录管理员账号，或输入管理员令牌后重试";

export async function guardSourceResponse(res: SourceResponse): Promise<SourceGuardOutcome> {
  let body: Record<string, unknown> | null = null;
  try {
    const value = await res.json();
    if (value && typeof value === "object") body = value as Record<string, unknown>;
  } catch {
    // 网关 HTML、空响应等也属于失败，不能让调用方显示操作成功。
  }
  const message = typeof body?.error === "string" ? body.error : "";
  if (res.status === 401 || (body?.success !== true && isAdminAuthError(message))) {
    return { kind: "admin-auth", message: ADMIN_HINT };
  }
  if (!res.ok) {
    return { kind: "business", message: message || `请求失败（HTTP ${res.status}）` };
  }
  if (body?.success !== true) {
    return { kind: "business", message: message || "操作失败：服务器未返回有效的成功响应" };
  }
  return { kind: "ok", data: body.data ?? body };
}

export async function assertSourceOk<T = unknown>(res: SourceResponse): Promise<T> {
  const outcome = await guardSourceResponse(res);
  if (outcome.kind === "ok") return outcome.data as T;
  throw new Error(outcome.message);
}
