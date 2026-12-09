/**
 * 管理控制台操作策略（纯函数，可单测）
 * ------------------------------------------------------------------
 * 这里只做「能不能做」的判定，不碰数据库；真正的数据变更在 adminUsers.ts。
 * 硬规则：
 *   1. 非管理员一律拒绝；
 *   2. 管理员不能禁用 / 降权 / 删除自己；
 *   3. 最后一个可用管理员不能被禁用 / 降权 / 删除（防止把自己锁在门外）；
 *   4. 状态与角色前置条件不满足时拒绝并给出中文原因。
 */

export type AdminAction =
  | "setPassword"
  | "disable"
  | "enable"
  | "forceLogout"
  | "promote"
  | "demote"
  | "delete"
  | "createResetLink";

export interface AdminActor {
  id: number;
  isAdmin: boolean;
}

export interface AdminTarget {
  id: number;
  isAdmin: boolean;
  status: string;
}

export interface PolicyContext {
  /** 当前处于 active 状态的管理员数量 */
  activeAdminCount: number;
}

export interface PolicyResult {
  ok: boolean;
  reason?: string;
}

const SELF_PROTECTED: AdminAction[] = ["disable", "demote", "delete"];
const LAST_ADMIN_PROTECTED: AdminAction[] = ["disable", "demote", "delete"];

export function canPerform(
  actor: AdminActor,
  target: AdminTarget,
  action: AdminAction,
  context: PolicyContext,
): PolicyResult {
  if (!actor.isAdmin) return { ok: false, reason: "需要管理员权限" };
  if (actor.id === target.id && SELF_PROTECTED.includes(action)) {
    return { ok: false, reason: "不能对自己执行该操作，请更换目标账号" };
  }
  if (
    target.isAdmin &&
    LAST_ADMIN_PROTECTED.includes(action) &&
    context.activeAdminCount <= 1
  ) {
    return { ok: false, reason: "系统必须至少保留一个可用的管理员账号" };
  }

  switch (action) {
    case "disable":
      if (target.status !== "active") {
        return { ok: false, reason: "该账号当前不是启用状态，无法禁用" };
      }
      return { ok: true };
    case "enable":
      if (target.status !== "disabled") {
        return { ok: false, reason: "该账号当前不是禁用状态，无法启用" };
      }
      return { ok: true };
    case "promote":
      if (target.isAdmin) return { ok: false, reason: "该账号已经是管理员" };
      return { ok: true };
    case "demote":
      if (!target.isAdmin) return { ok: false, reason: "该账号不是管理员" };
      return { ok: true };
    default:
      return { ok: true };
  }
}
