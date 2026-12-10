"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Code2,
  CheckCircle2,
  Play,
  Sparkles,
  AlertCircle,
  Copy,
  Terminal,
  FileUp,
  Link2,
  Plus,
  Trash2,
  Loader2,
  Globe,
  X,
  Download,
  ChevronDown,
  Radio,
  ShieldCheck,
  Layers,
  Braces,
  RefreshCw,
  Zap,
  Search,
} from "lucide-react";
import type { CustomSourceScript } from "@/types/music";
import { PLATFORMS, PLATFORM_MAP, type QualityKey } from "@/lib/platforms";
import { safeJsonFetch } from "@/lib/apiClient";
import { resolveService, sourceService } from "@/lib/services";
import { isAppRuntime, appFetch } from "@/lib/appRuntime";
import { adminHeaders, getAdminToken, isAdminAuthError, setAdminToken } from "@/lib/adminToken";
import { assertSourceOk } from "@/lib/sourceAdminGuard";

interface SourceHubDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeSource: CustomSourceScript | null;
  onSelectActiveSource: (source: CustomSourceScript) => void;
  sources: CustomSourceScript[];
  onSourcesChanged: () => void;
  onOpenAuth: () => void;
  /** 打开「兼容测试 · 隔离试听台」 */
  onOpenBench: () => void;
}

type SectionKey = "import" | "list" | "editor";

const NEW_SCRIPT_TEMPLATE = `/**
 * @name 我的 LX 自定义音源
 * @description 按 LX Music 官方自定义源协议解析 musicUrl
 * @version 1.0.0
 * @author 开发者
 * @homepage https://lxmusic.toside.cn/desktop/custom-source
 */
const { EVENT_NAMES, request, on, send } = globalThis.lx;

const httpRequest = (url, options = { method: 'GET' }) =>
  new Promise((resolve, reject) => {
    request(url, options, (err, resp) => {
      if (err) return reject(err);
      resolve(resp.body);
    });
  });

on(EVENT_NAMES.request, ({ source, action, info }) => {
  if (action !== 'musicUrl') return Promise.reject(new Error('不支持的 action: ' + action));
  const { musicInfo, type } = info;

  if (source === 'wy') {
    return Promise.resolve(
      'https://music.163.com/song/media/outer/url?id=' + musicInfo.songmid + '.mp3'
    );
  }
  return Promise.reject(new Error('未实现平台: ' + source));
});

send(EVENT_NAMES.inited, {
  openDevTools: false,
  sources: {
    wy: { name: '网易云示例源', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k'] }
  }
});`;

function Section({
  title,
  icon: Icon,
  open,
  onToggle,
  badge,
  children,
}: {
  title: string;
  icon: React.ElementType;
  open: boolean;
  onToggle: () => void;
  badge?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)]">
      <button
        onClick={onToggle}
        className="flex w-full items-center gap-2.5 bg-[var(--holo-surface-sunken)] px-4 py-3 text-left transition hover:bg-[var(--holo-surface-hover)]"
      >
        <Icon className="h-4 w-4 shrink-0 text-[var(--holo-red)]" />
        <span className="flex-1 text-sm font-semibold text-[var(--holo-text-strong)]">{title}</span>
        {badge}
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--holo-text-subtle)] transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {open && <div className="border-t border-[var(--holo-border)] p-4">{children}</div>}
    </div>
  );
}

function CapabilityChip({ label, active, color }: { label: string; active: boolean; color?: string }) {
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
        active ? "text-white" : "bg-[var(--holo-surface-hover)] text-[var(--holo-text-subtle)]"
      }`}
      style={active ? { background: color ?? "#c20c0c" } : undefined}
      title={active ? `${label} 可解析` : `${label} 未声明`}
    >
      {label}
    </span>
  );
}

export default function SourceHubDrawer({
  isOpen,
  onClose,
  activeSource,
  onSelectActiveSource,
  sources,
  onSourcesChanged,
  onOpenAuth,
  onOpenBench,
}: SourceHubDrawerProps) {
  const [selectedScriptId, setSelectedScriptId] = useState<number | null>(null);
  const [editingCode, setEditingCode] = useState("");
  const [scriptName, setScriptName] = useState("");
  const [scriptDesc, setScriptDesc] = useState("");
  const [testOutput, setTestOutput] = useState<any>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [testingId, setTestingId] = useState<number | null>(null);
  const [sections, setSections] = useState<Record<SectionKey, boolean>>({
    import: false,
    list: true,
    editor: false,
  });

  const [importUrl, setImportUrl] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectScript = useCallback((s: CustomSourceScript) => {
    setSelectedScriptId(s.id);
    setEditingCode(s.code);
    setScriptName(s.name);
    setScriptDesc(s.description || "");
    setTestOutput(null);
  }, []);

  /*
   * 「打开时选中当前源 / 切换激活源时跟随」用 React 官方渲染期状态调整模式。
   * key = 开合状态 +▶ 激活源 id 的边沿：
   *   · 关→开：选中当前激活源（没有则列表头一个）—— 与原 effect 一致；
   *   · 开着切换激活源：编辑器跟随 —— 与原 effect 一致；
   *   · 开着仅 sources 引用变化（各种写操作后 loadSources 刷新列表）：
   *     **不再**把编辑中间态重置掉 —— 这正是旧实现的过度触发（写操作完
   *     列表一刷新，编辑器就被重置），行为改进且有注释背书。
   */
  const [prevOpenKey, setPrevOpenKey] = useState<string | null>(null);
  const openKey = isOpen ? `o:${activeSource?.id ?? ""}` : null;
  if (prevOpenKey !== openKey) {
    setPrevOpenKey(openKey);
    if (isOpen) {
      const current = activeSource ? sources.find((s) => s.id === activeSource.id) ?? sources[0] : sources[0];
      if (current) selectScript(current);
    }
  }

  const flash = (type: "ok" | "err", text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 4000);
  };

  /* ---------- 管理员鉴权：账号会话或管理员令牌 ---------- */
  const [adminTokenInput, setAdminTokenInput] = useState("");
  const [showTokenInput, setShowTokenInput] = useState(false);
  const selectedScript = sources.find((s) => s.id === selectedScriptId);

  const sourceRequest = async <T,>(url: string, init: RequestInit = {}): Promise<T> => {
    try {
      const headers = new Headers(init.headers);
      for (const [key, value] of Object.entries(adminHeaders())) headers.set(key, value);
      const res = isAppRuntime
        ? await appFetch(url, { ...init, headers })
        : await fetch(url, { ...init, headers });
      const data = await assertSourceOk<T>(res);
      setShowTokenInput(false);
      return data;
    } catch (e) {
      if (isAdminAuthError(e instanceof Error ? e.message : String(e))) setShowTokenInput(true);
      throw e;
    }
  };
  const appSaveSource = async (code: string, name: string, description: string) => sourceService.importScript(code, name, description);
  const handleSaveToken = () => {
    setAdminToken(adminTokenInput);
    setShowTokenInput(false);
    setAdminTokenInput("");
    flash("ok", getAdminToken() ? "管理员令牌已保存，请重试刚才的操作" : "已清除令牌");
  };

  const toggleSection = (key: SectionKey) =>
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));

  const platformOf = (id: string) => PLATFORM_MAP[id as keyof typeof PLATFORM_MAP];

  /** 能力矩阵：从脚本元信息推导支持平台 */
  const capability = useMemo(() => {
    const map = new Map<string, Set<string>>();
    sources.forEach((s) => map.set(s.name, new Set(s.supportedPlatforms ?? [])));
    return map;
  }, [sources]);

  // ---------- 导入：URL ----------
  const handleUrlImport = async () => {
    const url = importUrl.trim();
    if (!url) return flash("err", "请输入远程脚本 URL");
    setIsImporting(true);
    try {
      if (isAppRuntime) {
        const remote = await fetch(url);
        if (!remote.ok) throw new Error(`远程拉取失败（${remote.status}）`);
        const code = await remote.text();
        if (!code.trim()) throw new Error("远程脚本为空");
        const result = await appSaveSource(code, url.split("/").pop() || "远程音源", `从 URL 导入：${url}`);
        if (!result.ok || !result.data) throw new Error(result.error?.detail || "入库失败");
        flash("ok", `已导入并自动授权生效：${result.data.name}`);
        setImportUrl(""); setSections((p) => ({ ...p, import: false })); await onSourcesChanged(); selectScript(result.data); return;
      }
      const remote = await sourceRequest<{ code: string; fileName: string; meta?: { name?: string; description?: string }; size: number }>("/api/sources/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const created = await sourceRequest<CustomSourceScript>("/api/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: remote.code,
          name: remote.meta?.name || remote.fileName,
          description: remote.meta?.description || `从 URL 导入（${(remote.size / 1024).toFixed(1)}KB）`,
        }),
      });

      flash("ok", `已导入并自动授权生效：${created.name}`);
      setImportUrl("");
      setSections((p) => ({ ...p, import: false }));
      await onSourcesChanged();
      selectScript(created);
    } catch (e: any) {
      flash("err", e?.message || "导入失败");
    } finally {
      setIsImporting(false);
    }
  };

  // ---------- 导入：本地 .js ----------
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/\.(js|mjs|cjs|txt)$/i.test(file.name)) return flash("err", "仅支持 .js / .mjs / .cjs 脚本");
    if (file.size > 512 * 1024) return flash("err", "脚本超过 512KB");
    try {
      const code = await file.text();
      if (isAppRuntime) { const result = await appSaveSource(code, file.name.replace(/\.(js|mjs|cjs|txt)$/i, ""), `从本地文件 ${file.name} 导入`); if (!result.ok || !result.data) throw new Error(result.error?.detail || "文件导入失败"); flash("ok", `已导入并自动授权生效：${result.data.name}`); await onSourcesChanged(); selectScript(result.data); return; }
      const created = await sourceRequest<CustomSourceScript>("/api/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          name: file.name.replace(/\.(js|mjs|cjs|txt)$/i, ""),
          description: `从本地文件 ${file.name} 导入`,
        }),
      });
      flash("ok", `已导入并自动授权生效：${created.name}`);
      await onSourcesChanged();
      selectScript(created);
    } catch (err: any) {
      flash("err", err?.message || "读取文件失败");
    }
  };

  // ---------- 新建 ----------
  const handleCreateNew = async () => {
    try {
      if (isAppRuntime) { const result = await appSaveSource(NEW_SCRIPT_TEMPLATE, `新建音源 ${new Date().toLocaleTimeString("zh-CN", { hour12: false })}`, "App 内置自定义音源"); if (!result.ok || !result.data) throw new Error(result.error?.detail || "创建失败"); setSections((p) => ({ ...p, editor: true })); await onSourcesChanged(); selectScript(result.data); return; }
      const created = await sourceRequest<CustomSourceScript>("/api/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: NEW_SCRIPT_TEMPLATE, name: `新建音源 ${new Date().toLocaleTimeString("zh-CN", { hour12: false })}` }),
      });
      flash("ok", "已创建并自动授权，请在编辑器中完善");
      setSections((p) => ({ ...p, editor: true }));
      await onSourcesChanged();
      selectScript(created);
    } catch (e: any) {
      flash("err", e?.message || "创建失败");
    }
  };

  // ---------- 启用（授权） ----------
  const handleActivate = async (s: CustomSourceScript) => {
    try {
      if (isAppRuntime) { const result = await sourceService.enable(s.id); if (!result.ok) throw new Error(result.error?.detail || "启用失败"); onSelectActiveSource({ ...s, enabled: true }); flash("ok", `已授权生效：${s.name}`); await onSourcesChanged(); return; }
      const updated = await sourceRequest<CustomSourceScript>("/api/sources", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: s.id, enabled: true }),
      });
      onSelectActiveSource({ ...s, ...updated, enabled: true });
      flash("ok", `已授权生效：${s.name}`);
      await onSourcesChanged();
    } catch (e: any) {
      flash("err", e?.message || "启用失败");
    }
  };

  // ---------- 删除 ----------
  const handleDelete = async (s: CustomSourceScript) => {
    if (s.isBuiltin || s.id === 0) return flash("err", "内置音源不可删除");
    if (isAppRuntime) { if (!confirm(`确认删除音源「${s.name}」？`)) return; const result = await sourceService.remove(s.id); if (!result.ok) return flash("err", result.error?.detail || "删除失败"); flash("ok", "已删除"); await onSourcesChanged(); return; }
    if (!confirm(`确认删除音源「${s.name}」？`)) return;
    try {
      await sourceRequest(`/api/sources?id=${s.id}`, { method: "DELETE" });
      flash("ok", "已删除");
      if (selectedScriptId === s.id) {
        const remaining = sources.find((item) => item.id !== s.id && item.enabled)
          ?? sources.find((item) => item.id !== s.id && item.isBuiltin)
          ?? sources.find((item) => item.id !== s.id);
        if (remaining) selectScript(remaining);
        else {
          setSelectedScriptId(null);
          setEditingCode("");
          setScriptName("");
          setScriptDesc("");
        }
      }
      await onSourcesChanged();
    } catch (e: any) {
      flash("err", e?.message || "删除失败");
    }
  };

  // ---------- 保存 ----------
  const handleSave = async () => {
    if (selectedScriptId === null) return;
    setIsSaving(true);
    try {
      if (isAppRuntime) { const result = await sourceService.update(selectedScriptId, editingCode, scriptName, scriptDesc); if (!result.ok) throw new Error(result.error?.detail || "保存失败"); flash("ok", "已保存"); await onSourcesChanged(); return; }
      const copyBuiltin = !!selectedScript?.isBuiltin;
      const saved = await sourceRequest<CustomSourceScript>("/api/sources", {
        method: copyBuiltin ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(copyBuiltin ? {} : { id: selectedScriptId }),
          code: editingCode,
          name: copyBuiltin ? `${scriptName}（副本）` : scriptName,
          description: scriptDesc,
        }),
      });
      flash("ok", copyBuiltin ? "已另存为自定义音源并启用" : "已保存并通过 LX 初始化校验");
      await onSourcesChanged();
      selectScript(saved);
    } catch (e: any) {
      flash("err", e?.message || "保存失败");
    } finally {
      setIsSaving(false);
    }
  };

  // ---------- 测试单个音源 ----------
  const runTest = async (code: string, sourceId?: number | null) => {
    setIsTesting(true);
    setTestOutput(null);
    try {
      const testInfo = { id: "186016", platform: "netease" as const, name: "晴天（测试）", artist: "周杰伦", album: "叶惠美", duration: 269, picUrl: "", nativeParams: { songmid: "186016" } };
      const result = await resolveService.resolve({ musicInfo: testInfo, sourceId: sourceId ?? null, sourceMode: "single", quality: "128k", publicFallback: true });
      setTestOutput(result.ok ? { success: true, data: result.data } : { success: false, error: result.error?.detail || "测试失败" });
    } catch (e: any) {
      setTestOutput({ success: false, error: e?.message || "测试失败" });
    } finally {
      setIsTesting(false);
    }
  };

  const handleTestSource = async (s: CustomSourceScript) => {
    setTestingId(s.id);
    await runTest(s.code, s.id);
    setTestingId(null);
    setSections((p) => ({ ...p, editor: true }));
    selectScript(s);
  };

  const handleExport = () => {
    const blob = new Blob([editingCode], { type: "text/javascript" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${scriptName || "music-holo-source"}.js`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-[55] bg-black/30" onClick={onClose} />
      <aside className="animate-slide-in fixed inset-y-0 right-0 z-[56] flex w-full max-w-[560px] flex-col bg-[var(--holo-surface-hover)] shadow-2xl">
        {/* 头部 */}
        <header className="flex shrink-0 items-center gap-3 bg-gradient-to-r from-[#c20c0c] to-[#a00a0a] px-5 py-4 text-white">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15">
            <Code2 className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-base font-bold">
              音源中枢
              <span className="rounded-full bg-black/25 px-2 py-0.5 text-[10px] font-mono">LX Engine</span>
            </h2>
            <p className="text-[11px] text-white/75">添加脚本即授权 · 能力自动识别 · 与播放器实时联动</p>
          </div>
          <button
            onClick={() => setShowTokenInput((value) => !value)}
            className="rounded-lg px-2 py-1.5 text-xs hover:bg-white/15"
          >
            管理权限
          </button>
          <button onClick={onClose} className="rounded-full p-2 hover:bg-white/15" title="关闭">
            <X className="h-5 w-5" />
          </button>
        </header>

        {notice && (
          <div
            role="status"
            className={`shrink-0 px-5 py-2 text-xs ${
              notice.type === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
            }`}
          >
            {notice.text}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".js,.mjs,.cjs,.txt,text/javascript"
          className="hidden"
          onChange={handleFileChange}
        />

        {/* 管理员账号与令牌均可授权；401 后自动展开。 */}
        {showTokenInput && (
          <div className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2.5">
            <p className="mb-1.5 text-[11px] font-semibold text-amber-800">
              脚本管理需要管理员权限，请登录管理员账号，或输入管理员令牌后重试。
            </p>
            <button
              onClick={onOpenAuth}
              className="mb-2 rounded-lg border border-amber-400 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              登录管理员账号
            </button>
            <div className="flex gap-2">
              <input
                type="password"
                aria-label="管理员令牌"
                value={adminTokenInput}
                onChange={(e) => setAdminTokenInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSaveToken()}
                placeholder="ADMIN_TOKEN"
                className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-[var(--holo-surface)] px-2.5 py-1.5 text-xs outline-none focus:border-amber-500"
              />
              <button
                onClick={handleSaveToken}
                className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-amber-600"
              >
                保存
              </button>
              <button
                onClick={() => setShowTokenInput(false)}
                className="rounded-lg px-2 py-1.5 text-xs text-amber-700 transition hover:bg-amber-100"
              >
                收起
              </button>
            </div>
          </div>
        )}

        {/* 滚动内容区（抽屉自身不溢出） */}
        <div className="no-scrollbar flex-1 space-y-3 overflow-y-auto p-4">
          {/* 当前生效音源 */}
          <div className="rounded-xl border border-[var(--holo-red)]/25 bg-gradient-to-br from-[var(--holo-surface-active)] to-[var(--holo-surface)] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--holo-red)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              当前已授权音源
            </div>
            <p className="mt-1.5 truncate text-sm font-bold text-[var(--holo-text-strong)]">{activeSource?.name ?? "暂无"}</p>
            <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--holo-text-subtle)]">
              {activeSource?.description || "导入或新建一个 LX 音源脚本后会自动授权生效"}
            </p>
            <div className="mt-3 flex flex-wrap gap-1">
              {PLATFORMS.map((p) => (
                <CapabilityChip
                  key={p.id}
                  label={p.short}
                  active={!!activeSource?.supportedPlatforms?.includes(p.id)}
                  color={p.color}
                />
              ))}
            </div>
          </div>

          {/* 添加音源（可折叠） */}
          <Section
            title="添加音源脚本（导入即自动授权）"
            icon={Plus}
            open={sections.import}
            onToggle={() => toggleSection("import")}
            badge={
              <span className="rounded-full bg-[var(--holo-surface-hover)] px-2 py-0.5 text-[10px] text-[var(--holo-text-subtle)]">
                URL / 文件 / 模板
              </span>
            }
          >
            <div className="space-y-3">
              <div className="flex gap-2">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 py-2.5 text-xs font-medium text-[var(--holo-text-muted)] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
                >
                  <FileUp className="h-4 w-4" />
                  本地 .js 文件
                </button>
                <button
                  onClick={handleCreateNew}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 py-2.5 text-xs font-medium text-[var(--holo-text-muted)] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
                >
                  <Terminal className="h-4 w-4" />
                  新建模板
                </button>
              </div>

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Globe className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--holo-text-subtle)]" />
                  <input
                    value={importUrl}
                    onChange={(e) => setImportUrl(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleUrlImport()}
                    placeholder="https://.../xxx.js"
                    className="h-10 w-full rounded-lg border border-[var(--holo-border)] pl-8 pr-3 font-mono text-xs text-[var(--holo-text-strong)] outline-none focus:border-[var(--holo-red)]"
                  />
                </div>
                <button
                  onClick={handleUrlImport}
                  disabled={isImporting}
                  className="flex items-center gap-1.5 rounded-lg bg-[var(--holo-fill)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--holo-fill)] disabled:opacity-50"
                >
                  {isImporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                  拉取
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--holo-text-subtle)]">
                导入后自动执行 LX 初始化校验，通过即<b className="text-[var(--holo-red)]">自动授权为生效音源</b>；
                同时自动识别其声明的平台与音质，无需手动配置。
              </p>
            </div>
          </Section>

          {/* 音源列表（可折叠） */}
          <Section
            title={`音源列表（${sources.length}）`}
            icon={Layers}
            open={sections.list}
            onToggle={() => toggleSection("list")}
            badge={
              <span className="rounded-full bg-[var(--holo-surface-hover)] px-2 py-0.5 text-[10px] text-[var(--holo-text-subtle)]">
                {sources.filter((s) => s.enabled).length} 生效
              </span>
            }
          >
            <div className="space-y-2">
              {sources.map((s) => {
                const isActive = activeSource?.id === s.id;
                const isSelected = selectedScriptId === s.id;
                return (
                  <div
                    key={s.id}
                    className={`rounded-lg border p-3 transition ${
                      isActive
                        ? "border-[var(--holo-red)] bg-[var(--holo-surface-active)]"
                        : isSelected
                        ? "border-[var(--holo-border)] bg-[var(--holo-surface-sunken)]"
                        : "border-[var(--holo-border)] bg-[var(--holo-surface)] hover:border-[var(--holo-border)]"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[var(--holo-text-strong)]">{s.name}</span>
                          {s.isBuiltin && (
                            <span className="shrink-0 rounded bg-[var(--holo-surface-hover)] px-1 text-[10px] text-[var(--holo-text-subtle)]">内置</span>
                          )}
                          {isActive && (
                            <span className="flex shrink-0 items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              生效中
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--holo-text-subtle)]">
                          {s.description || "自定义音源脚本"}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-[var(--holo-text-subtle)]">v{s.version}</span>
                    </div>

                    {/* 能力可视化 */}
                    <div className="mt-2 flex flex-wrap gap-1">
                      {PLATFORMS.map((p) => (
                        <CapabilityChip
                          key={p.id}
                          label={p.short}
                          active={!!s.supportedPlatforms?.includes(p.id)}
                          color={p.color}
                        />
                      ))}
                    </div>

                    <div className="mt-2.5 flex items-center gap-1.5 border-t border-[var(--holo-border)] pt-2.5">
                      {!isActive && (
                        <button
                          onClick={() => handleActivate(s)}
                          className="rounded-md bg-[var(--holo-fill)] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[var(--holo-fill)]"
                        >
                          授权启用
                        </button>
                      )}
                      <button
                        onClick={() => {
                          selectScript(s);
                          setSections((p) => ({ ...p, editor: true }));
                        }}
                        className="rounded-md border border-[var(--holo-border)] px-2.5 py-1 text-[11px] text-[var(--holo-text-muted)] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
                      >
                        编辑
                      </button>
                      <button
                        onClick={() => handleTestSource(s)}
                        disabled={testingId === s.id}
                        className="flex items-center gap-1 rounded-md border border-[var(--holo-border)] px-2.5 py-1 text-[11px] text-[var(--holo-text-muted)] transition hover:border-emerald-500 hover:text-emerald-600 disabled:opacity-50"
                      >
                        {testingId === s.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                        测试
                      </button>
                      <button
                        onClick={() => selectScript(s)}
                        className="ml-auto rounded-md p-1 text-[var(--holo-text-subtle)] transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"
                        title="查看源码"
                      >
                        <Braces className="h-3.5 w-3.5" />
                      </button>
                      {!s.isBuiltin && (
                        <button
                          onClick={() => handleDelete(s)}
                          className="rounded-md p-1 text-[var(--holo-text-subtle)] transition hover:bg-rose-50 hover:text-rose-500"
                          title="删除"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>

          {/* 脚本编辑器（可折叠） */}
          <Section
            title="脚本编辑器"
            icon={Terminal}
            open={sections.editor}
            onToggle={() => toggleSection("editor")}
            badge={
              <span className="rounded-full bg-[var(--holo-surface-hover)] px-2 py-0.5 text-[10px] text-[var(--holo-text-subtle)]">
                {editingCode.length} 字符
              </span>
            }
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={scriptName}
                  onChange={(e) => setScriptName(e.target.value)}
                  placeholder="脚本名称"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--holo-border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--holo-text-strong)] outline-none focus:border-[var(--holo-red)]"
                />
                <button
                  onClick={() => navigator.clipboard.writeText(editingCode)}
                  className="flex items-center gap-1 rounded-lg border border-[var(--holo-border)] px-2.5 py-1.5 text-[11px] text-[var(--holo-text-muted)] hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
                >
                  <Copy className="h-3 w-3" />
                  复制
                </button>
                <button
                  onClick={() => runTest(editingCode, selectedScriptId)}
                  disabled={isTesting}
                  className="flex items-center gap-1 rounded-lg border border-emerald-300 px-2.5 py-1.5 text-[11px] text-emerald-600 hover:bg-emerald-50 disabled:opacity-50"
                >
                  <Play className="h-3 w-3" />
                  {isTesting ? "解析中" : "运行测试"}
                </button>
                <button
                  onClick={handleSave}
                  disabled={isSaving || selectedScriptId === null}
                  className="rounded-lg bg-[var(--holo-fill)] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[var(--holo-fill)] disabled:opacity-50"
                >
                  {isSaving ? "保存中" : selectedScript?.isBuiltin && !isAppRuntime ? "另存为新音源" : "保存"}
                </button>
                <button
                  onClick={handleExport}
                  className="rounded-lg border border-[var(--holo-border)] p-1.5 text-[var(--holo-text-muted)] hover:border-[var(--holo-red)]"
                  title="导出"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
              </div>

              {selectedScript?.isBuiltin && !isAppRuntime && (
                <p className="text-[11px] text-[var(--holo-text-muted)]">
                  内置脚本随应用更新；修改后将另存为自定义音源并启用。
                </p>
              )}
              <div className="overflow-hidden rounded-lg border border-[#292929] bg-[#171717]">
                <div className="flex items-center justify-between border-b border-white/10 px-3 py-2 text-[10px] text-white/50">
                  <span className="flex items-center gap-1.5">
                    <Braces className="h-3 w-3 text-[#ff6b6b]" />
                    music_resolver.js
                  </span>
                  <span>on(EVENT_NAMES.request) → Promise&lt;url&gt;</span>
                </div>
                <textarea
                  aria-label="音源脚本代码"
                  value={editingCode}
                  onChange={(e) => setEditingCode(e.target.value)}
                  spellCheck={false}
                  className="h-64 w-full resize-y bg-transparent p-3 font-mono text-[11px] leading-relaxed text-cyan-100 outline-none"
                />
              </div>

              {testOutput && (
                <div
                  className={`rounded-lg border p-3 text-[11px] ${
                    testOutput.success
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  <div className="mb-1.5 flex items-center gap-1.5 font-semibold">
                    {testOutput.success ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
                    {testOutput.success ? "解析成功" : "解析失败"}
                  </div>
                  {testOutput.success ? (
                    <div className="space-y-1 break-all">
                      <p>
                        地址：
                        <a href={testOutput.data?.url} target="_blank" rel="noreferrer" className="underline">
                          {testOutput.data?.url}
                        </a>
                      </p>
                      <p>
                        音质：{testOutput.data?.quality} · 引擎：{testOutput.data?.sourceName}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <p>{testOutput.error}</p>
                      {!!testOutput.suggestions?.length && (
                        <ul className="list-inside list-disc text-rose-400">
                          {testOutput.suggestions.map((item: string) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      )}
                      {testOutput.lxMusicInfo && (
                        <details>
                          <summary className="cursor-pointer">查看传入脚本的 musicInfo</summary>
                          <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap text-[10px]">
                            {JSON.stringify(testOutput.lxMusicInfo, null, 2)}
                          </pre>
                        </details>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </Section>

          {/* 兼容测试 · 试听台 */}
          <div className="rounded-xl border border-[var(--holo-border)] bg-[var(--holo-tint-5)] p-4">
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--holo-text-strong)]">
              <Search className="h-3.5 w-3.5 text-[var(--holo-red)]" />
              兼容测试
            </div>
            <p className="mb-3 text-[11px] leading-relaxed text-[var(--holo-text-subtle)]">
              试听台会用平台适配器<b className="text-[var(--holo-text-muted)]">实时搜索真实曲目</b>并自动填入平台原生 ID，
              再交给指定音源解析，解析成功后可在台内直接试听验证是否真的出声。
            </p>
            <button
              onClick={onOpenBench}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--holo-red)] bg-[var(--holo-surface)] px-3 py-2 text-xs font-semibold text-[var(--holo-red)] transition hover:bg-[var(--holo-fill)] hover:text-white"
            >
              <Radio className="h-3.5 w-3.5" />
              打开试听台
            </button>
          </div>

          {/* 数据流说明 */}
          <div className="rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] p-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--holo-text-strong)]">
              <Radio className="h-3.5 w-3.5 text-[var(--holo-red)]" />
              Holo 职责边界
            </div>
            <ol className="space-y-1 text-[11px] leading-relaxed text-[var(--holo-text-muted)]">
              <li>① 平台适配器：搜索 / 榜单 / 歌手 / 专辑 / 原生 ID / 封面</li>
              <li>② 自定义音源：musicUrl / lyric / pic / 临时 URL</li>
              <li>③ Music Holo：规范化 · 授权 · 队列 · 播放器 · 歌词舞台 · 3D</li>
            </ol>
          </div>
        </div>
      </aside>
    </>
  );
}
