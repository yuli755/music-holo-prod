"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { readAdminResponse } from "@/lib/adminResponse";

interface AuditItem {
  id: number;
  action: string;
  detail: Record<string, unknown> | null;
  createdAt: string;
  adminUsername: string;
  targetUsername: string | null;
  targetUserId: number | null;
}

interface AuditStats {
  total: number;
  highRisk: number;
  oldest: string | null;
  newest: string | null;
}

interface AuditData {
  items: AuditItem[];
  total: number;
  page: number;
  stats?: AuditStats;
}

const ACTION_LABELS: Record<string, string> = {
  "user.disable": "禁用账号",
  "user.enable": "启用账号",
  "user.set_password": "设置新密码",
  "user.force_logout": "强制下线",
  "user.promote": "提升为管理员",
  "user.demote": "取消管理员",
  "user.delete": "删除账号",
  "user.reset_link": "生成重置链接",
};

export default function AdminAuditLog() {
  const [items, setItems] = useState<AuditItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(30);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState("");
  const [stats, setStats] = useState<AuditStats | null>(null);
  const [reauthPassword, setReauthPassword] = useState("");
  const [cleanupOpen, setCleanupOpen] = useState(false);

  const load = useCallback(
    async (targetPage = page) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ page: String(targetPage), pageSize: String(pageSize) });
        if (action) params.set("action", action);
        const response = await fetch(`/api/admin/audit?${params.toString()}`, {
          cache: "no-store",
        });
        const data = await readAdminResponse<AuditData>(response, "审计日志加载失败");
        setItems(data.items);
        setTotal(data.total);
        setPage(data.page);
        setStats(data.stats || null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "审计日志加载失败");
      } finally {
        setLoading(false);
      }
    },
    [action, page, pageSize],
  );

  useEffect(() => {
    const timer = globalThis.setTimeout(() => void load(1), 0);
    return () => globalThis.clearTimeout(timer);
  }, [load]);

  const cleanup = async () => {
    setError(null);
    try {
      const response = await fetch("/api/admin/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "purgeExpired", reauthPassword }),
      });
      await readAdminResponse<{ deleted: number }>(response, "清理审计日志失败");
      setCleanupOpen(false);
      setReauthPassword("");
      await load(page);
    } catch (err) {
      setError(err instanceof Error ? err.message : "清理审计日志失败");
    }
  };

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <section className="holo-card rounded-2xl p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-black text-[var(--holo-text-strong)]">操作审计</h2>
          <p className="text-[10px] text-[var(--holo-text-subtle)]">风险分级保留：高风险 365 天 / 中风险 180 天 / 普通 90 天</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => { window.location.href = `/api/admin/audit?format=csv&action=${encodeURIComponent(action)}`; }} className="rounded-lg border border-[var(--holo-border)] px-2.5 py-1.5 text-[10px] font-semibold text-[var(--holo-text-muted)]">导出 CSV</button>
          <button type="button" onClick={() => setCleanupOpen(true)} className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-[10px] font-semibold text-rose-600">清理过期日志</button>
        </div>
        <button
          type="button"
          onClick={() => void load(page)}
          className="flex h-8 items-center gap-1 rounded-lg border border-[var(--holo-border)] px-2.5 text-[11px] font-semibold text-[var(--holo-text-muted)]"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          刷新
        </button>
      </div>

      <div className="mb-3 flex flex-wrap gap-2 text-[10px] text-[var(--holo-text-subtle)]">
        <select value={action} onChange={(event) => { setAction(event.target.value); setPage(1); }} className="h-8 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-2">
          <option value="">全部动作</option><option value="user.disable">禁用账号</option><option value="user.delete">删除账号</option><option value="user.set_password">设置新密码</option><option value="user.force_logout">强制下线</option><option value="system.registration">注册开关</option>
        </select>
        <span>当前 {stats?.total ?? total} 条</span><span>高风险 {stats?.highRisk ?? "—"} 条</span><span>最早 {stats?.oldest ? new Date(stats.oldest).toLocaleDateString("zh-CN") : "—"}</span>
      </div>
      {error && (
        <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
          {error}
        </div>
      )}

      <div className="overflow-x-auto">
        <table data-testid="admin-audit-table" className="w-full min-w-[640px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--holo-border)] text-[10px] text-[var(--holo-text-subtle)]">
              <th className="px-2 py-2 font-medium">时间</th>
              <th className="px-2 py-2 font-medium">操作者</th>
              <th className="px-2 py-2 font-medium">动作</th>
              <th className="px-2 py-2 font-medium">目标账号</th>
              <th className="px-2 py-2 font-medium">详情</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-b border-[var(--holo-divider)]">
                <td className="px-2 py-2.5 text-[var(--holo-text-muted)]">
                  {new Date(item.createdAt).toLocaleString("zh-CN", { hour12: false })}
                </td>
                <td className="px-2 py-2.5 font-mono text-[11px] text-[var(--holo-text-muted)]">
                  @{item.adminUsername}
                </td>
                <td className="px-2 py-2.5 font-semibold text-[var(--holo-text-strong)]">
                  {ACTION_LABELS[item.action] || item.action}
                </td>
                <td className="px-2 py-2.5 font-mono text-[11px] text-[var(--holo-text-muted)]">
                  {item.targetUsername ? `@${item.targetUsername}` : "—"}
                </td>
                <td className="px-2 py-2.5 text-[11px] text-[var(--holo-text-subtle)]">
                  {item.detail && Object.keys(item.detail).length
                    ? JSON.stringify(item.detail)
                    : "—"}
                </td>
              </tr>
            ))}
            {!items.length && !loading && (
              <tr>
                <td colSpan={5} className="px-2 py-10 text-center text-xs text-[var(--holo-text-subtle)]">
                  暂无审计记录
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--holo-text-subtle)]">
        <span>共 {total} 条 · 第 {page}/{pageCount} 页</span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => void load(page - 1)}
            className="rounded-lg border border-[var(--holo-border)] px-2.5 py-1 disabled:opacity-40"
          >
            上一页
          </button>
          <button
            type="button"
            disabled={page >= pageCount}
            onClick={() => void load(page + 1)}
            className="rounded-lg border border-[var(--holo-border)] px-2.5 py-1 disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      </div>
      {cleanupOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[var(--holo-surface)] p-5 shadow-2xl">
            <h3 className="text-sm font-black">清理过期审计日志</h3>
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--holo-text-muted)]">将按风险分级删除超过保留期限的日志。该操作不可撤销，需要输入当前管理员密码。</p>
            <input type="password" value={reauthPassword} onChange={(event) => setReauthPassword(event.target.value)} placeholder="当前管理员密码" className="mt-3 h-9 w-full rounded-lg border border-[var(--holo-border)] px-3 text-xs outline-none" />
            <div className="mt-3 flex justify-end gap-2"><button type="button" onClick={() => setCleanupOpen(false)} className="rounded-lg border border-[var(--holo-border)] px-3 py-1.5 text-xs">取消</button><button type="button" onClick={() => void cleanup()} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white">确认清理</button></div>
          </div>
        </div>
      )}
    </section>
  );
}
