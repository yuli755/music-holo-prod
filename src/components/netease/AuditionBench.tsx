"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Play,
  Pause,
  Loader2,
  Braces,
  CheckCircle2,
  AlertCircle,
  X,
  Radio,
  ShieldCheck,
  Zap,
  Send,
  Music2,
} from "lucide-react";
import type { CustomSourceScript, RawPlatformTrack } from "@/types/music";
import { PLATFORMS, QUALITY_OPTIONS, toLxMusicInfo, toMusicInfo, type QualityKey } from "@/lib/platforms";
import { catalogService, resolveService } from "@/lib/services";
import type { PlatformId } from "@/lib/platforms";
import Dropdown from "@/components/ui/Dropdown";
import HoloImage from "./HoloImage";

interface AuditionBenchProps {
  isOpen: boolean;
  onClose: () => void;
  sources: CustomSourceScript[];
  activeSource: CustomSourceScript | null;
  /** 试听成功后送入全局统一播放器 */
  onSendToPlayer: (track: RawPlatformTrack) => void;
  defaultPlatform?: string;
  defaultSourceId?: number | null;
}

export default function AuditionBench({
  isOpen,
  onClose,
  sources,
  activeSource,
  onSendToPlayer,
  defaultPlatform = "netease",
  defaultSourceId = null,
}: AuditionBenchProps) {
  const [platform, setPlatform] = useState(defaultPlatform);
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState<RawPlatformTrack[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<RawPlatformTrack | null>(null);

  const [sourceId, setSourceId] = useState<number | null>(defaultSourceId ?? activeSource?.id ?? null);
  const [quality, setQuality] = useState<QualityKey>("320k");
  const [publicFallback, setPublicFallback] = useState(true);

  const [resolving, setResolving] = useState(false);
  const [outcome, setOutcome] = useState<any>(null);
  const [benchError, setBenchError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const operationRef = useRef(0);
  useEffect(() => {
    return () => {
      operationRef.current += 1;
      const audio = audioRef.current;
      if (audio) { audio.pause(); audio.removeAttribute("src"); audio.load(); }
    };
  }, [isOpen]);

  /*
   * 「开合边沿重置默认值」用 React 官方的**渲染期状态调整**模式：
   * 与上一帧比较 isOpen，变了就在渲染内同步 setState（React 会立即重跑本组件，
   * 不产生级联渲染）。effect 版会在挂载/依赖变化时多触发且被 lint 判为级联源头。
   */
  const [prevOpen, setPrevOpen] = useState(isOpen);
  if (prevOpen !== isOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setPlatform(defaultPlatform);
      setSourceId(defaultSourceId ?? activeSource?.id ?? null);
    }
  }

  const musicInfo = useMemo(() => (selected ? toMusicInfo(selected) : null), [selected]);
  const lxJson = useMemo(
    () => (musicInfo ? toLxMusicInfo(musicInfo, ["128k", "320k", "flac", "hires"]) : null),
    [musicInfo]
  );

  const runSearch = async () => {
    const q = keyword.trim();
    if (!q) return;
    setSearching(true);
    setSelected(null);
    setOutcome(null);
    setBenchError(null);
    const operation = ++operationRef.current;
    try {
      const result = await catalogService.search(q, platform as PlatformId);
      if (operation !== operationRef.current) return;
      setResults(result.ok ? result.data.tracks : []);
      if (!result.ok) setBenchError(result.error?.detail || "平台目录搜索失败");
    } catch (e: any) {
      setBenchError(e?.message || "搜索失败");
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
    }
    setPlaying(false);
  };

  /**
   * 惰性创建试听音频元素（只在首次试听时 new Audio()）。
   *
   * 独立函数持有 ref 写入，而不是在 useEffect/异步回调里写 audioRef.current ——
   * 后者会被 react-hooks/immutability 判为「effect 内修改 ref」而报错。
   */
  const ensureBenchAudio = (): HTMLAudioElement => {
    const existing = audioRef.current;
    if (existing) return existing;
    const created = new Audio();
    created.onplay = () => setPlaying(true);
    created.onpause = () => setPlaying(false);
    created.onerror = () => {
      setPlaying(false);
      setBenchError("试听台无法解码该直链（可能已过期或被 CDN 拒绝）");
    };
    audioRef.current = created;
    return created;
  };

  const runResolve = async () => {
    if (!musicInfo) {
      setBenchError("请先从平台搜索结果中选择一首曲目");
      return;
    }
    stopAudio();
    setResolving(true);
    setOutcome(null);
    setBenchError(null);
    const operation = ++operationRef.current;
    try {
      const result = await resolveService.resolve({ musicInfo, sourceId, sourceMode: sourceId ? "single" : "auto", quality, publicFallback });
      if (operation !== operationRef.current) return;
      const json = result.ok ? { success: true, data: result.data } : { success: false, error: result.error?.detail || "解析失败" };
      setOutcome(json);
      if (json.success && json.data?.url) {
        const playable = json.data.url;
        const a = ensureBenchAudio();
        a.src = playable;
        a.play().catch(() => setPlaying(false));
      } else {
        setBenchError(json.error || "未获得可播放直链");
      }
    } catch (e: any) {
      setBenchError(e?.message || "解析失败");
    } finally {
      setResolving(false);
    }
  };

  const toggleBenchPlay = () => {
    const a = audioRef.current;
    if (!a || !a.src) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  };

  const closeBench = () => { operationRef.current += 1; stopAudio(); setResolving(false); setSearching(false); onClose(); };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="animate-fade-in flex max-h-[92vh] w-full max-w-[980px] flex-col overflow-hidden rounded-2xl bg-[var(--holo-surface-hover)] shadow-2xl">
        {/* 头部 */}
        <header className="flex shrink-0 items-center gap-3 bg-gradient-to-r from-[#c20c0c] to-[#a00a0a] px-5 py-3.5 text-white">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15">
            <Radio className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold">兼容测试 · 隔离试听台</h2>
            <p className="text-[11px] text-white/75">
              平台适配器实时选歌 → 自动填充真实原生 ID → 指定音源解析 → 内联试听验证
            </p>
          </div>
          <button onClick={closeBench} className="rounded-full p-2 hover:bg-white/15" title="关闭">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="no-scrollbar grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* 左：平台搜索与选歌 */}
          <div className="space-y-3">
            <div className="rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] p-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--holo-text-muted)]">
                <Music2 className="h-3.5 w-3.5 text-[var(--holo-red)]" />
                ① 选择平台目录（宿主适配器，与音源脚本解耦）
              </div>
              <div className="mb-2 flex flex-wrap gap-1">
                {PLATFORMS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setPlatform(p.id)}
                    className={`rounded-md px-2 py-1 text-[11px] transition ${
                      platform === p.id
                        ? "text-white"
                        : "bg-[var(--holo-surface-hover)] text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)]"
                    }`}
                    style={platform === p.id ? { background: p.color } : undefined}
                  >
                    {p.short}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch();
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--holo-text-subtle)]" />
                  <input
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="歌名 / 歌手，例如：甲乙丙丁"
                    className="h-9 w-full rounded-lg border border-[var(--holo-border)] pl-8 pr-2 text-xs outline-none focus:border-[var(--holo-red)]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching}
                  className="rounded-lg bg-[var(--holo-fill)] px-3 text-xs font-semibold text-white hover:bg-[var(--holo-fill)] disabled:opacity-50"
                >
                  {searching ? "检索中" : "搜索"}
                </button>
              </form>
            </div>

            <div className="max-h-[300px] overflow-y-auto rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] no-scrollbar">
              {results.length === 0 ? (
                <p className="p-6 text-center text-xs text-[var(--holo-text-subtle)]">
                  {searching ? "正在请求平台公开接口…" : "搜索后点击任意曲目，自动填入真实平台原生 ID"}
                </p>
              ) : (
                <ul>
                  {results.map((t, i) => {
                    const active = selected?.id === t.id && selected?.platformId === t.platformId;
                    return (
                      <li
                        key={`${t.platformId}-${t.id}-${i}`}
                        onClick={() => {
                          setSelected(t);
                          setOutcome(null);
                          setBenchError(null);
                        }}
                        className={`flex cursor-pointer items-center gap-2.5 border-b border-[var(--holo-border)] px-3 py-2 text-xs transition ${
                          active ? "bg-[var(--holo-surface-active)]" : "hover:bg-[var(--holo-surface-sunken)]"
                        }`}
                      >
                        <HoloImage
                          src={t.picUrl || t.album?.picUrl}
                          alt={t.name}
                          wrapperClassName="relative h-9 w-9 shrink-0 overflow-hidden rounded"
                          sizes="36px"
                        />
                        <div className="min-w-0 flex-1">
                          <p className={`truncate ${active ? "font-semibold text-[var(--holo-red)]" : "text-[var(--holo-text-strong)]"}`}>
                            {t.name}
                          </p>
                          <p className="truncate text-[10px] text-[var(--holo-text-subtle)]">
                            {t.artists.map((a) => a.name).join(" / ")} · ID {t.id}
                          </p>
                        </div>
                        {active && <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--holo-red)]" />}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* 右：解析配置 + musicInfo + 试听 */}
          <div className="space-y-3">
            <div className="rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] p-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--holo-text-muted)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--holo-red)]" />
                ② 授权音源与音质（默认自动信任，无需逐次确认）
              </div>
              <div className="space-y-2">
                <Dropdown
                  dropUp={false}
                  className="w-full"
                  value={sourceId === null ? "auto" : String(sourceId)}
                  onChange={(v: string) => setSourceId(v === "auto" ? null : Number(v))}
                  title="选择解析音源"
                  ariaLabel="选择解析音源"
                  options={[
                    { value: "auto", label: "智能路由", hint: "自动兜底" },
                    ...sources.map((s) => ({
                      value: String(s.id),
                      label: s.name,
                      hint:
                        selected && !s.supportedPlatforms?.includes(selected.platformId)
                          ? "不支持"
                          : undefined,
                    })),
                  ]}
                />

                <div className="flex flex-wrap gap-1">
                  {QUALITY_OPTIONS.slice(0, 6).map((q) => (
                    <button
                      key={q.value}
                      onClick={() => setQuality(q.value)}
                      className={`rounded-md px-2 py-1 text-[11px] transition ${
                        quality === q.value
                          ? "bg-[var(--holo-fill)] text-white"
                          : "bg-[var(--holo-surface-hover)] text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)]"
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--holo-text-muted)]">
                  <input
                    type="checkbox"
                    checked={publicFallback}
                    onChange={(e) => setPublicFallback(e.target.checked)}
                    className="accent-[#c20c0c]"
                  />
                  音源失败时自动启用平台公开直链兜底（含探针校验）
                </label>
              </div>
            </div>

            {/* musicInfo JSON 可视化 */}
            <div className="overflow-hidden rounded-xl border border-[#292929] bg-[#171717] text-white">
              <div className="flex items-center gap-1.5 border-b border-white/10 px-3 py-2 text-[11px] text-white/70">
                <Braces className="h-3 w-3 text-[#ff6b6b]" />
                ③ 实际传给音源脚本的 musicInfo（自动生成，可核对）
              </div>
              <pre className="no-scrollbar max-h-[150px] overflow-auto p-3 text-[10px] leading-relaxed text-sky-200">
                {lxJson ? JSON.stringify(lxJson, null, 2) : "// 请先在左侧选择一首曲目"}
              </pre>
            </div>

            {/* 解析与试听 */}
            <div className="rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] p-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--holo-text-muted)]">
                <Zap className="h-3.5 w-3.5 text-[var(--holo-red)]" />
                ④ 解析并试听
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => void runResolve()}
                  disabled={!musicInfo || resolving}
                  className="flex items-center gap-1.5 rounded-lg bg-[var(--holo-fill)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--holo-fill)] disabled:opacity-40"
                >
                  {resolving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  {resolving ? "解析中…" : "解析并试听"}
                </button>
                {outcome?.success && (
                  <>
                    <button
                      onClick={toggleBenchPlay}
                      className="flex items-center gap-1.5 rounded-lg border border-[var(--holo-border)] px-3 py-2 text-xs text-[var(--holo-text-muted)] hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
                    >
                      {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {playing ? "暂停" : "播放"}
                    </button>
                    <button
                      onClick={() => {
                        stopAudio();
                        if (selected) onSendToPlayer(selected);
                        closeBench();
                      }}
                      className="flex items-center gap-1.5 rounded-lg border border-emerald-300 px-3 py-2 text-xs text-emerald-700 hover:bg-emerald-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      送入主播放器
                    </button>
                  </>
                )}
              </div>

              {benchError && (
                <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-rose-50 p-2.5 text-[11px] leading-relaxed text-rose-700">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{benchError}</span>
                </div>
              )}

              {outcome?.success && (
                <div className="mt-2 space-y-1.5 rounded-lg bg-emerald-50 p-2.5 text-[11px] text-emerald-800">
                  <p className="flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    解析成功 · {outcome.data.quality} · 探针{outcome.data.probed ? "已通过" : "未启用"}
                  </p>
                  <p className="break-all text-emerald-700">通道：{outcome.data.sourceName}</p>
                  <p className="break-all text-[10px] text-emerald-600">{outcome.data.url}</p>
                  {outcome.data.contentLength > 0 && (
                    <p className="text-[10px] text-emerald-600">
                      音频体积：{(outcome.data.contentLength / 1048576).toFixed(2)} MB ·{" "}
                      {outcome.data.contentType}
                    </p>
                  )}
                </div>
              )}

              {!!outcome?.attempts?.length && (
                <details className="mt-2 rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface-sunken)] p-2 text-[11px]">
                  <summary className="cursor-pointer font-semibold text-[var(--holo-text-muted)]">
                    解析尝试轨迹（{outcome.attempts.length}）
                  </summary>
                  <ul className="mt-1.5 space-y-1">
                    {outcome.attempts.map((a: any, i: number) => (
                      <li key={i} className="flex items-start gap-1.5 text-[var(--holo-text-muted)]">
                        <span className={a.success ? "text-emerald-600" : "text-[var(--holo-red)]"}>
                          {a.success ? "✓" : "✗"}
                        </span>
                        <span className="min-w-0 break-words">
                          {a.sourceName} · {a.quality || "-"}
                          {a.error ? ` — ${a.error}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
