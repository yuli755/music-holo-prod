"use client";

import { useEffect, useState } from "react";
import { readAdminResponse } from "@/lib/adminResponse";

interface SystemData {
  database: { ok: boolean; latencyMs: number };
  users: { total: number };
  sources: { total: number; enabled: number };
  registration: { enabled: boolean; controlledBy: string; requiresRestart: boolean };
  runtime: { nodeEnv: string; port: string };
  health: { windowHours: number; endpoints: Array<{ endpointId: string; scope: string; total: number; successRate: number; avgLatency: number; lastError: string | null }>; dimensions?: Array<{ platform: string; quality: string; scope: string; total: number; successRate: number; avgLatency: number; p95: number }>; trend7d: Array<{ day: string; total: number; successRate: number; avgLatency: number; p50: number; p95: number }>; trend30d: Array<{ day: string; total: number; successRate: number; avgLatency: number; p50: number; p95: number }>; circuits: Array<{ endpointId: string; status: string; failures: number; cooldownUntil: number | null }> };
}

export default function AdminSystemPage() {
  const [data, setData] = useState<SystemData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    fetch("/api/admin/system", { cache: "no-store" })
      .then((response) => readAdminResponse<SystemData>(response, "系统面板加载失败"))
      .then((nextData) => setData(nextData))
      .catch((err) => setError(err instanceof Error ? err.message : "系统面板加载失败"));
  }, []);
  if (error) return <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">{error}</div>;
  if (!data) return <div className="rounded-xl border border-[var(--holo-border)] p-4 text-xs text-[var(--holo-text-muted)]">读取系统状态中…</div>;
  const toggleRegistration = async () => {
    setSaving(true);
    try {
      const response: Response = await fetch("/api/admin/system", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "setRegistration", enabled: !data.registration.enabled }) });
      const result = await readAdminResponse<{ enabled: boolean }>(response, "更新系统注册策略失败");
      setData({ ...data, registration: { ...data.registration, enabled: result.enabled } });
    } catch (err) { setError(err instanceof Error ? err.message : "更新失败"); } finally { setSaving(false); }
  };
  return (
    <div data-testid="admin-system" className="space-y-4">
      <div><h2 className="text-lg font-black">系统面板</h2><p className="text-xs text-[var(--holo-text-subtle)]">P2：部署、数据库、用户与音源运行概览</p></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["数据库", data.database.ok ? `正常 · ${data.database.latencyMs}ms` : "异常"],
          ["用户", `${data.users.total} 个账号`],
          ["音源", `${data.sources.enabled}/${data.sources.total} 个启用`],
          ["运行环境", `${data.runtime.nodeEnv} · :${data.runtime.port}`],
        ].map(([label, value]) => <div key={label} className="holo-card rounded-2xl p-4"><p className="text-[10px] text-[var(--holo-text-subtle)]">{label}</p><p className="mt-2 text-sm font-bold">{value}</p></div>)}
      </div>
      <section className="holo-card rounded-2xl p-4"><div className="flex items-center justify-between gap-3"><div><h3 className="text-sm font-bold">公网注册策略</h3><p className="mt-1 text-xs text-[var(--holo-text-muted)]">当前：{data.registration.enabled ? "已开放" : "已关闭"}；管理员在线切换，立即生效。</p></div><button type="button" onClick={toggleRegistration} disabled={saving} className="rounded-lg bg-[var(--holo-fill)] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving ? "保存中…" : data.registration.enabled ? "关闭注册" : "开放注册"}</button></div></section>
      <section className="holo-card rounded-2xl p-4"><h3 className="text-sm font-bold">按平台 / 音质分布（近 {data.health.windowHours} 小时）</h3><div className="mt-2 space-y-1">{data.health.dimensions?.length ? data.health.dimensions.slice(0, 12).map((item) => <div key={`${item.platform}:${item.quality}:${item.scope}`} className="flex items-center justify-between gap-2 text-[11px]"><span className="min-w-0 truncate font-mono">{item.platform} · {item.quality} · {item.scope}</span><span className={item.successRate >= 90 ? "text-emerald-600" : item.successRate >= 70 ? "text-amber-600" : "text-rose-600"}>{item.successRate}% · {item.total} 次 · P95 {item.p95}ms</span></div>) : <span className="text-xs text-[var(--holo-text-subtle)]">暂无维度数据</span>}</div></section>
      <section className="holo-card rounded-2xl p-4"><h3 className="text-sm font-bold">健康趋势（7 天）</h3><div className="mt-2 grid gap-1 text-[10px] text-[var(--holo-text-muted)]">{data.health.trend7d.length ? data.health.trend7d.slice(-7).map((item) => <div key={item.day} className="flex justify-between"><span>{item.day}</span><span>成功率 {item.successRate}% · P50 {item.p50}ms · P95 {item.p95}ms</span></div>) : <span>暂无趋势数据</span>}</div></section>
      <section className="holo-card rounded-2xl p-4"><h3 className="text-sm font-bold">熔断状态</h3><div className="mt-2 space-y-1">{data.health.circuits.length ? data.health.circuits.map((item) => <div key={item.endpointId} className="flex justify-between text-[11px]"><span className="font-mono">{item.endpointId}</span><span className={item.status === "open" ? "text-rose-600" : "text-emerald-600"}>{item.status} · failures {item.failures}</span></div>) : <span className="text-xs text-[var(--holo-text-subtle)]">暂无活动熔断</span>}</div></section>
      <section className="holo-card rounded-2xl p-4"><h3 className="text-sm font-bold">音源/端点健康（近 {data.health.windowHours} 小时）</h3><div className="mt-2 space-y-2">{data.health.endpoints.length ? data.health.endpoints.slice(0, 12).map((item) => <div key={`${item.scope}:${item.endpointId}`} className="flex items-center justify-between gap-3 rounded-lg bg-[var(--holo-surface-sunken)] p-2 text-[11px]"><span className="min-w-0 truncate font-mono">{item.scope} · {item.endpointId}</span><span className={item.successRate >= 90 ? "text-emerald-600" : item.successRate >= 70 ? "text-amber-600" : "text-rose-600"}>{item.successRate}% · {item.avgLatency}ms</span></div>) : <p className="text-xs text-[var(--holo-text-subtle)]">暂无服务端健康事件；新播放/目录请求会逐步累积数据。</p>}</div></section>
      <section className="holo-card rounded-2xl p-4"><h3 className="text-sm font-bold">部署建议</h3><ul className="mt-2 list-inside list-disc space-y-1 text-xs text-[var(--holo-text-muted)]"><li>数据库端口仅绑定 127.0.0.1，不应对公网暴露。</li><li>定期备份 PostgreSQL 数据库和 `.env` 中的部署密钥。</li><li>管理员密码、ADMIN_TOKEN 不应提交到代码仓库。</li></ul></section>
    </div>
  );
}
