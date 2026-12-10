"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCog,
  UserX,
  X,
} from "lucide-react";
import { readAdminResponse } from "@/lib/adminResponse";

interface AdminUserSummary {
  id: number;
  username: string;
  displayName: string | null;
  isAdmin: boolean;
  status: string;
  disabledReason: string | null;
  disabledUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  recoveryCodesRemaining: number;
  hasSecurityQuestion: boolean;
  activeResetLinks: number;
}

interface AdminUserDetail extends AdminUserSummary {
  stats: {
    favorites: number;
    playlists: number;
    playlistTracks: number;
    history: number;
    totalPlays: number;
  };
}

interface UserListData {
  items: AdminUserSummary[];
  page: number;
  total: number;
  summary: { total: number; active: number; disabled: number; admins: number };
}

type ActionKey =
  | "setPassword"
  | "disable"
  | "enable"
  | "forceLogout"
  | "promote"
  | "demote"
  | "delete"
  | "createResetLink";

const ACTION_META: Record<
  ActionKey,
  { title: string; confirm: string; danger?: boolean; needsReauth?: boolean; needsPassword?: boolean }
> = {
  setPassword: {
    title: "管理员设定新密码",
    confirm: "确认设置新密码",
    needsReauth: true,
    needsPassword: true,
  },
  disable: { title: "禁用账号", confirm: "确认禁用", danger: true },
  enable: { title: "启用账号", confirm: "确认启用" },
  forceLogout: { title: "强制下线", confirm: "确认强制下线", danger: true },
  promote: { title: "提升为管理员", confirm: "确认提权", needsReauth: true },
  demote: { title: "取消管理员权限", confirm: "确认降权", danger: true, needsReauth: true },
  delete: { title: "删除账号", confirm: "确认删除", danger: true, needsReauth: true },
  createResetLink: { title: "生成临时重置链接", confirm: "生成链接" },
};

function formatTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("zh-CN", { hour12: false });
}

export default function AdminConsole() {
  const [items, setItems] = useState<AdminUserSummary[]>([]);
  const [summary, setSummary] = useState({ total: 0, active: 0, disabled: 0, admins: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [modal, setModal] = useState<ActionKey | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [reauthPassword, setReauthPassword] = useState("");
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [resetLink, setResetLink] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [batchAction, setBatchAction] = useState<"disable" | "enable" | "forceLogout" | "">("");

  const loadUsers = useCallback(
    async (targetPage = page) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(pageSize),
        });
        if (search.trim()) params.set("search", search.trim());
        if (statusFilter) params.set("status", statusFilter);
        if (roleFilter) params.set("role", roleFilter);
        const response = await fetch(`/api/admin/users?${params.toString()}`, {
          cache: "no-store",
        });
        const data = await readAdminResponse<UserListData>(response, "用户列表加载失败");
        setItems(data.items);
        setSummary(data.summary);
        setTotal(data.total);
        setPage(data.page);
      } catch (error) {
        setToast({
          type: "err",
          text: error instanceof Error ? error.message : "用户列表加载失败",
        });
      } finally {
        setLoading(false);
      }
    },
    [page, pageSize, roleFilter, search, statusFilter],
  );

  useEffect(() => {
    const timer = globalThis.setTimeout(() => void loadUsers(1), 0);
    return () => globalThis.clearTimeout(timer);
  }, [loadUsers]);

  const openDetail = async (user: AdminUserSummary) => {
    setDetailLoading(true);
    setResetLink(null);
    try {
      const response = await fetch(`/api/admin/users/${user.id}`, { cache: "no-store" });
      setDetail(await readAdminResponse<AdminUserDetail>(response, "用户详情加载失败"));
    } catch (error) {
      setToast({
        type: "err",
        text: error instanceof Error ? error.message : "用户详情加载失败",
      });
    } finally {
      setDetailLoading(false);
    }
  };

  const openModal = (action: ActionKey) => {
    setModal(action);
    setNewPassword("");
    setReauthPassword("");
    setReason("");
    setUntil("");
  };

  const closeModal = () => {
    setModal(null);
    setNewPassword("");
    setReauthPassword("");
    setReason("");
    setUntil("");
  };

  const runAction = async () => {
    if (!modal || !detail) return;
    setBusy(true);
    try {
      const payload: Record<string, unknown> = { action: modal };
      if (ACTION_META[modal].needsPassword) payload.newPassword = newPassword;
      if (ACTION_META[modal].needsReauth) payload.reauthPassword = reauthPassword;
      if (modal === "disable") {
        payload.reason = reason;
        payload.until = until ? new Date(until).toISOString() : null;
      }
      const response = await fetch(`/api/admin/users/${detail.id}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await readAdminResponse<{ message?: string; url?: string }>(response, "操作失败");
      setToast({ type: "ok", text: result.message || "操作完成" });
      if (modal === "createResetLink" && result.url) {
        setResetLink(result.url);
      }
      closeModal();
      if (modal === "delete") {
        setDetail(null);
      } else {
        await openDetail(detail);
      }
      await loadUsers(page);
    } catch (error) {
      setToast({
        type: "err",
        text: error instanceof Error ? error.message : "操作失败",
      });
    } finally {
      setBusy(false);
    }
  };

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const runBatch = async () => {
    if (!batchAction || !selectedIds.length) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/users/batch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userIds: selectedIds, action: batchAction, reason: "管理员批量操作" }) });
      const data = await readAdminResponse<{ results: Array<{ ok: boolean }> }>(response, "批量操作失败");
      setToast({ type: "ok", text: `批量操作完成：${data.results.filter((item) => item.ok).length}/${selectedIds.length}` });
      setSelectedIds([]); setBatchAction(""); await loadUsers(page);
    } catch (error) { setToast({ type: "err", text: error instanceof Error ? error.message : "批量操作失败" }); } finally { setBusy(false); }
  };

  return (
    <div data-testid="admin-console" className="space-y-4">
      {toast && (
        <div
          data-testid="admin-toast"
          role="status"
          className={`rounded-xl border px-3 py-2 text-xs ${
            toast.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {toast.text}
        </div>
      )}

      <section data-testid="admin-summary" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "账号总数", value: summary.total },
          { label: "启用中", value: summary.active },
          { label: "已禁用", value: summary.disabled },
          { label: "管理员", value: summary.admins },
        ].map((card) => (
          <div key={card.label} className="holo-card rounded-2xl p-3">
            <p className="text-[10px] font-medium text-[var(--holo-text-subtle)]">{card.label}</p>
            <p className="mt-1 text-xl font-black text-[var(--holo-text-strong)]">{card.value}</p>
          </div>
        ))}
      </section>

      <section className="holo-card rounded-2xl p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && <><select value={batchAction} onChange={(event) => setBatchAction(event.target.value as typeof batchAction)} className="h-9 rounded-xl border border-amber-300 bg-amber-50 px-2 text-xs"><option value="">批量操作…</option><option value="disable">批量禁用</option><option value="enable">批量启用</option><option value="forceLogout">批量强制下线</option></select><button type="button" onClick={() => void runBatch()} disabled={!batchAction || busy} className="h-9 rounded-xl bg-amber-600 px-3 text-xs font-semibold text-white disabled:opacity-50">执行 {selectedIds.length} 项</button></>}
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--holo-text-subtle)]" />
            <input
              data-testid="admin-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void loadUsers(1);
              }}
              placeholder="搜索用户名或昵称"
              className="h-9 w-full rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] pl-8 pr-3 text-xs outline-none focus:border-[var(--holo-red)]"
            />
          </div>
          <select
            data-testid="admin-status-filter"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
            className="h-9 rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2.5 text-xs outline-none focus:border-[var(--holo-red)]"
          >
            <option value="">全部状态</option>
            <option value="active">启用中</option>
            <option value="disabled">已禁用</option>
          </select>
          <select
            data-testid="admin-role-filter"
            value={roleFilter}
            onChange={(event) => {
              setRoleFilter(event.target.value);
              setPage(1);
            }}
            className="h-9 rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2.5 text-xs outline-none focus:border-[var(--holo-red)]"
          >
            <option value="">全部角色</option>
            <option value="admin">管理员</option>
            <option value="user">普通用户</option>
          </select>
          <button
            type="button"
            onClick={() => void loadUsers(page)}
            className="flex h-9 items-center gap-1 rounded-xl border border-[var(--holo-border)] px-3 text-xs font-semibold text-[var(--holo-text-muted)] hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            刷新
          </button>
          <button
            type="button"
            data-testid="admin-export-csv"
            onClick={() => { window.location.href = `/api/admin/users/export?${new URLSearchParams({ search, status: statusFilter, role: roleFilter })}`; }}
            className="h-9 rounded-xl border border-[var(--holo-border)] px-3 text-xs font-semibold text-[var(--holo-text-muted)] hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
          >
            导出 CSV
          </button>
        </div>

        <div className="overflow-x-auto">
          <table data-testid="admin-user-table" className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--holo-border)] text-[10px] text-[var(--holo-text-subtle)]">
                <th className="px-2 py-2 font-medium"><input type="checkbox" aria-label="选择当前页全部" onChange={(event) => setSelectedIds(event.target.checked ? items.map((item) => item.id) : [])} /></th>
                <th className="px-2 py-2 font-medium">账号</th>
                <th className="px-2 py-2 font-medium">角色</th>
                <th className="px-2 py-2 font-medium">状态</th>
                <th className="px-2 py-2 font-medium">注册时间</th>
                <th className="px-2 py-2 font-medium">最后登录</th>
                <th className="px-2 py-2 font-medium">找回能力</th>
                <th className="px-2 py-2 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((user) => (
                <tr
                  key={user.id}
                  data-testid={`admin-user-row-${user.username}`}
                  onClick={() => void openDetail(user)}
                  className="cursor-pointer border-b border-[var(--holo-divider)] transition hover:bg-[var(--holo-surface-hover)]"
                >
                  <td className="px-2 py-2.5" onClick={(event) => event.stopPropagation()}><input type="checkbox" aria-label={`选择 ${user.username}`} checked={selectedIds.includes(user.id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...new Set([...current, user.id])] : current.filter((id) => id !== user.id))} /></td>
                  <td className="px-2 py-2.5">
                    <p className="font-semibold text-[var(--holo-text-strong)]">
                      {user.displayName || user.username}
                    </p>
                    <p className="font-mono text-[10px] text-[var(--holo-text-subtle)]">@{user.username}</p>
                  </td>
                  <td className="px-2 py-2.5">
                    {user.isAdmin ? (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">管理员</span>
                    ) : (
                      <span className="rounded bg-[var(--holo-surface-hover)] px-1.5 py-0.5 text-[10px] text-[var(--holo-text-muted)]">普通用户</span>
                    )}
                  </td>
                  <td className="px-2 py-2.5">
                    {user.status === "disabled" ? (
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                        已禁用{user.disabledUntil ? "（临时）" : ""}
                      </span>
                    ) : (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">启用中</span>
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-[var(--holo-text-muted)]">{formatTime(user.createdAt)}</td>
                  <td className="px-2 py-2.5 text-[var(--holo-text-muted)]">{formatTime(user.lastLoginAt)}</td>
                  <td className="px-2 py-2.5 text-[var(--holo-text-muted)]">
                    恢复码 {user.recoveryCodesRemaining}/8 · {user.hasSecurityQuestion ? "已设密保" : "未设密保"}
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        void openDetail(user);
                      }}
                      className="rounded-lg border border-[var(--holo-border)] px-2 py-1 text-[10px] font-semibold text-[var(--holo-text-muted)] hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
                    >
                      管理
                    </button>
                  </td>
                </tr>
              ))}
              {!items.length && !loading && (
                <tr>
                  <td colSpan={7} className="px-2 py-10 text-center text-xs text-[var(--holo-text-subtle)]">
                    没有符合条件的账号
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--holo-text-subtle)]">
          <span>共 {total} 个账号 · 第 {page}/{pageCount} 页</span>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="admin-prev-page"
              disabled={page <= 1}
              onClick={() => void loadUsers(page - 1)}
              className="rounded-lg border border-[var(--holo-border)] px-2.5 py-1 disabled:opacity-40"
            >
              上一页
            </button>
            <button
              type="button"
              data-testid="admin-next-page"
              disabled={page >= pageCount}
              onClick={() => void loadUsers(page + 1)}
              className="rounded-lg border border-[var(--holo-border)] px-2.5 py-1 disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        </div>
      </section>

      {detail && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/35" onClick={() => setDetail(null)}>
          <aside
            data-testid="admin-user-detail"
            onClick={(event) => event.stopPropagation()}
            className="h-full w-full max-w-[480px] overflow-y-auto bg-[var(--holo-surface)] p-5 shadow-2xl"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-[var(--holo-text-strong)]">
                  {detail.displayName || detail.username}
                </h2>
                <p className="font-mono text-[11px] text-[var(--holo-text-subtle)]">
                  @{detail.username} · ID {detail.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="rounded-full p-1.5 text-[var(--holo-text-subtle)] hover:bg-[var(--holo-surface-hover)]"
                aria-label="关闭详情"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-2 text-[11px]">
              {[
                { label: "角色", value: detail.isAdmin ? "管理员" : "普通用户" },
                { label: "状态", value: detail.status === "disabled" ? "已禁用" : "启用中" },
                { label: "注册时间", value: formatTime(detail.createdAt) },
                { label: "最后登录", value: formatTime(detail.lastLoginAt) },
                { label: "收藏 / 歌单", value: `${detail.stats.favorites} / ${detail.stats.playlists}` },
                { label: "曲目 / 历史", value: `${detail.stats.playlistTracks} / ${detail.stats.history}` },
                { label: "累计播放", value: String(detail.stats.totalPlays) },
                { label: "找回能力", value: `恢复码 ${detail.recoveryCodesRemaining}/8 · ${detail.hasSecurityQuestion ? "密保已设" : "密保未设"}` },
              ].map((item) => (
                <div key={item.label} className="rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface-sunken)] p-2.5">
                  <p className="text-[10px] text-[var(--holo-text-subtle)]">{item.label}</p>
                  <p className="mt-0.5 font-semibold text-[var(--holo-text-strong)]">{item.value}</p>
                </div>
              ))}
            </div>

            {detail.disabledReason && (
              <p className="mb-3 rounded-lg bg-rose-50 px-2.5 py-2 text-[11px] text-rose-700">
                禁用原因：{detail.disabledReason}
              </p>
            )}

            {resetLink && (
              <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="mb-1 text-[11px] font-semibold text-amber-900">15 分钟临时重置链接</p>
                <div className="flex items-center gap-2">
                  <code data-testid="admin-reset-link" className="min-w-0 flex-1 truncate text-[10px] text-amber-900">
                    {resetLink}
                  </code>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(resetLink)}
                    className="flex shrink-0 items-center gap-1 rounded-md border border-amber-300 bg-[var(--holo-surface)] px-2 py-1 text-[10px] font-semibold text-amber-900"
                  >
                    <Copy className="h-3 w-3" />复制
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {detail.status === "disabled" ? (
                <button
                  type="button"
                  data-testid="admin-action-enable"
                  onClick={() => openModal("enable")}
                  className="flex items-center justify-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />启用账号
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="admin-action-disable"
                  onClick={() => openModal("disable")}
                  className="flex items-center justify-center gap-1 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
                >
                  <UserX className="h-3.5 w-3.5" />禁用账号
                </button>
              )}
              <button
                type="button"
                data-testid="admin-action-forceLogout"
                onClick={() => openModal("forceLogout")}
                className="flex items-center justify-center gap-1 rounded-xl border border-[var(--holo-border)] px-3 py-2 text-xs font-semibold text-[var(--holo-text-muted)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />强制下线
              </button>
              <button
                type="button"
                data-testid="admin-action-setPassword"
                onClick={() => openModal("setPassword")}
                className="flex items-center justify-center gap-1 rounded-xl border border-[var(--holo-border)] px-3 py-2 text-xs font-semibold text-[var(--holo-text-muted)]"
              >
                <KeyRound className="h-3.5 w-3.5" />设置新密码
              </button>
              <button
                type="button"
                data-testid="admin-action-resetLink"
                onClick={() => openModal("createResetLink")}
                className="flex items-center justify-center gap-1 rounded-xl border border-[var(--holo-border)] px-3 py-2 text-xs font-semibold text-[var(--holo-text-muted)]"
              >
                <Link2 className="h-3.5 w-3.5" />重置链接
              </button>
              {detail.isAdmin ? (
                <button
                  type="button"
                  data-testid="admin-action-demote"
                  onClick={() => openModal("demote")}
                  className="flex items-center justify-center gap-1 rounded-xl border border-[var(--holo-border)] px-3 py-2 text-xs font-semibold text-[var(--holo-text-muted)]"
                >
                  <UserCog className="h-3.5 w-3.5" />取消管理员
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="admin-action-promote"
                  onClick={() => openModal("promote")}
                  className="flex items-center justify-center gap-1 rounded-xl border border-[var(--holo-border)] px-3 py-2 text-xs font-semibold text-[var(--holo-text-muted)]"
                >
                  <UserCog className="h-3.5 w-3.5" />提升为管理员
                </button>
              )}
              <button
                type="button"
                data-testid="admin-action-delete"
                onClick={() => openModal("delete")}
                className="flex items-center justify-center gap-1 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />删除账号
              </button>
            </div>
          </aside>
        </div>
      )}

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[var(--holo-surface)] p-5 shadow-2xl">
            <h3 className="mb-1 flex items-center gap-1.5 text-sm font-black text-[var(--holo-text-strong)]">
              {ACTION_META[modal].danger && <AlertTriangle className="h-4 w-4 text-rose-600" />}
              {ACTION_META[modal].title}
            </h3>
            <p className="mb-3 text-[11px] leading-relaxed text-[var(--holo-text-subtle)]">
              目标账号：{detail?.displayName || detail?.username}
              {modal === "delete" && "。删除后其收藏、歌单、播放历史将一并清除，且不可恢复。"}
              {modal === "disable" && "。禁用后该账号无法登录，也无法使用恢复码或密保找回。"}
            </p>

            {modal === "disable" && (
              <div className="space-y-2">
                <input
                  data-testid="admin-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="禁用原因（可选）"
                  className="h-9 w-full rounded-xl border border-[var(--holo-border)] px-3 text-xs outline-none focus:border-[var(--holo-red)]"
                />
                <input
                  data-testid="admin-until"
                  type="datetime-local"
                  value={until}
                  onChange={(event) => setUntil(event.target.value)}
                  className="h-9 w-full rounded-xl border border-[var(--holo-border)] px-3 text-xs outline-none focus:border-[var(--holo-red)]"
                />
                <p className="text-[10px] text-[var(--holo-text-subtle)]">留空表示永久禁用；填写时间则到期自动恢复。</p>
              </div>
            )}

            {ACTION_META[modal].needsPassword && (
              <input
                data-testid="admin-new-password"
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder="为该账号设置的新密码（至少 8 位）"
                className="mt-2 h-9 w-full rounded-xl border border-[var(--holo-border)] px-3 text-xs outline-none focus:border-[var(--holo-red)]"
              />
            )}

            {ACTION_META[modal].needsReauth && (
              <input
                data-testid="admin-reauth-password"
                type="password"
                value={reauthPassword}
                onChange={(event) => setReauthPassword(event.target.value)}
                placeholder="再次输入你的管理员密码以确认"
                className="mt-2 h-9 w-full rounded-xl border border-[var(--holo-border)] px-3 text-xs outline-none focus:border-[var(--holo-red)]"
              />
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeModal}
                className="rounded-xl border border-[var(--holo-border)] px-3 py-2 text-xs font-semibold text-[var(--holo-text-muted)]"
              >
                取消
              </button>
              <button
                type="button"
                data-testid="admin-confirm"
                disabled={busy}
                onClick={() => void runAction()}
                className={`rounded-xl px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  ACTION_META[modal].danger ? "bg-rose-600" : "bg-[var(--holo-fill)]"
                }`}
              >
                {busy ? "执行中…" : ACTION_META[modal].confirm}
              </button>
            </div>
          </div>
        </div>
      )}

      {detailLoading && (
        <div className="fixed bottom-4 right-4 rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 py-2 text-[11px] text-[var(--holo-text-muted)] shadow-lg">
          正在加载用户详情…
        </div>
      )}
    </div>
  );
}
