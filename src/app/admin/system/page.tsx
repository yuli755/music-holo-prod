"use client";

import { useEffect, useState } from "react";
import { readAdminResponse } from "@/lib/adminResponse";
import {
  CircuitBadges,
  EndpointHealthRows,
  HealthDistributionBars,
  HealthTrendChart,
  type CircuitState,
  type EndpointHealth,
  type HealthDimension,
  type HealthTrendPoint,
} from "@/components/admin/HealthVisuals";

interface SystemData {
  database: { ok: boolean; latencyMs: number };
  users: { total: number };
  sources: { total: number; enabled: number };
  registration: { enabled: boolean; controlledBy: string; requiresRestart: boolean };
  runtime: { nodeEnv: string; port: string };
  health: {
    windowHours: number;
    endpoints: EndpointHealth[];
    dimensions?: HealthDimension[];
    trend7d: HealthTrendPoint[];
    trend30d: HealthTrendPoint[];
    circuits: CircuitState[];
  };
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
          ["数据库", data.database.ok ? `正常 · ${data.database.latencyMs}ms` : "异常", data.database.ok ? "var(--holo-ok)" : "var(--holo-bad)"],
          ["用户", `${data.users.total} 个账号`, null],
          ["音源", `${data.sources.enabled}/${data.sources.total} 个启用`, data.sources.enabled > 0 ? "var(--holo-ok)" : "var(--holo-warn)"],
          ["运行环境", `${data.runtime.nodeEnv} · :${data.runtime.port}`, null],
        ].map(([label, value, tone]) => <div key={label} className="holo-card rounded-2xl p-4"><p className="text-[10px] text-[var(--holo-text-subtle)]">{label}</p><p className="mt-2 text-sm font-bold" style={tone ? { color: tone as string } : undefined}>{value}</p></div>)}
      </div>
      <section className="holo-card rounded-2xl p-4"><div className="flex items-center justify-between gap-3"><div><h3 className="text-sm font-bold">公网注册策略</h3><p className="mt-1 text-xs text-[var(--holo-text-muted)]">当前：{data.registration.enabled ? "已开放" : "已关闭"}；管理员在线切换，立即生效。</p></div><button type="button" onClick={toggleRegistration} disabled={saving} className="rounded-lg bg-[var(--holo-fill)] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving ? "保存中…" : data.registration.enabled ? "关闭注册" : "开放注册"}</button></div></section>
      <section className="holo-card rounded-2xl p-4"><h3 className="text-sm font-bold">按平台 / 音质分布（近 {data.health.windowHours} 小时）</h3><div className="mt-2"><HealthDistributionBars items={data.health.dimensions} /></div></section>
      <section className="holo-card rounded-2xl p-4"><h3 className="text-sm font-bold">健康趋势（7 天）</h3><div className="mt-2"><HealthTrendChart trend7d={data.health.trend7d} trend30d={data.health.trend30d} /></div></section>
      <section className="holo-card rounded-2xl p-4"><h3 className="text-sm font-bold">熔断状态</h3><div className="mt-2"><CircuitBadges items={data.health.circuits} /></div></section>
      <section className="holo-card rounded-2xl p-4"><h3 className="text-sm font-bold">音源/端点健康（近 {data.health.windowHours} 小时）</h3><div className="mt-2"><EndpointHealthRows items={data.health.endpoints} /></div></section>
      <section className="holo-card rounded-2xl p-4"><h3 className="text-sm font-bold">部署建议</h3><ul className="mt-2 list-inside list-disc space-y-1 text-xs text-[var(--holo-text-muted)]"><li>数据库端口仅绑定 127.0.0.1，不应对公网暴露。</li><li>定期备份 PostgreSQL 数据库和 `.env` 中的部署密钥。</li><li>管理员密码、ADMIN_TOKEN 不应提交到代码仓库。</li></ul></section>
    </div>
  );
}
