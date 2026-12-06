"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Loader2,
  Radio,
  RefreshCw,
  Server,
  Signal,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { MusicInfo, RawPlatformTrack } from "@/types/music";
import type { PlayMode, QualityKey } from "@/lib/platforms";
import { PLATFORM_MAP, QUALITY_OPTIONS } from "@/lib/platforms";
import { EQUIVALENT_THRESHOLD, findPlatformEquivalents, type EquivalentGroup } from "@/lib/sourceSwitch";
import { cx } from "@/components/ui";

/**
 * 「音质与音源」切换面板
 * ------------------------------------------------------------------
 * 对标两家参照物的合体：
 * - QQ音乐的「音质阶梯」：每档标注规格与体积，可感知、可对比
 *   （臻品母带 203.8M / SQ 24bit·48kHz / HQ 320kbps / 标准 3.4M）；
 * - 聚合器独有能力：同一首歌同时在多个平台曲库收录，显式换源播放，
 *   而不是等解析失败才被动换源——这是单平台 App 给不了的界面。
 */

/** 各音质档位的规格说明（对标 QQ 每档的音质+体积描述） */
const QUALITY_SPEC: Partial<Record<QualityKey, { spec: string; note: string }>> = {
  "128k": { spec: "MP3 · 128kbps", note: "最省流量，弱网兜底" },
  "192k": { spec: "MP3 · 192kbps", note: "一般听感足够" },
  "320k": { spec: "MP3 · 320kbps", note: "主流高品质，通用性最好" },
  flac: { spec: "FLAC · 16bit/44.1kHz", note: "无损，保留全部细节" },
  hires: { spec: "FLAC · 24bit/48kHz 起", note: "高解析，接近录音室" },
  flac24bit: { spec: "FLAC · 24bit 起", note: "高解析无损" },
  spatial: { spec: "FLAC · 空间音频", note: "沉浸声场" },
  atmos: { spec: "Dolby Atmos", note: "全景声，需设备支持" },
  atmos_plus: { spec: "Dolby Atmos+", note: "全景声增强" },
  master: { spec: "Studio Master", note: "母带级，最高规格" },
};

interface QualitySourceSheetProps {
  track: MusicInfo;
  quality: QualityKey;
  actualQuality?: string | null;
  sourceName: string;
  engine?: string | null;
  onQuality: (q: QualityKey) => void;
  /** 用指定平台候选曲目换源播放 */
  onPlayTrack: (t: RawPlatformTrack) => void;
  onClose: () => void;
}

export default function QualitySourceSheet(props: QualitySourceSheetProps) {
  const { track, quality, actualQuality, sourceName, engine, onQuality, onPlayTrack, onClose } = props;

  const [groups, setGroups] = useState<EquivalentGroup[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [searched, setSearched] = useState(0);

  const currentPlatform = PLATFORM_MAP[track.platform];
  const liveQuality = actualQuality || quality;

  /**
   * 匹配各平台同曲（取数与 setState 分离）。
   * loading 由「已完成的 key ≠ 当前 track key」渲染期派生（React 官方的
   * props 变化调整模式）：换歌 / 手动刷新立刻回骨架态，陈旧请求结果丢弃。
   */
  const trackKey = `${track.platform}:${track.id}`;
  /** 最新 track key 的引用（仅 effect 内更新，渲染期只读） */
  const keyRef = useRef(trackKey);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== trackKey;

  /** 只取数不写状态；由调用方在 await 之后决定怎么用 */
  const fetchEquivalents = useCallback(
    () => findPlatformEquivalents(track),
    // track 内容稳定字段作为依赖，避免每次渲染重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [track.platform, track.id, track.name]
  );

  useEffect(() => {
    keyRef.current = trackKey;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetchEquivalents();
        if (cancelled || keyRef.current !== trackKey) return; // 换歌后旧请求：丢弃
        setGroups(res.groups);
        setErrors(res.errors);
        setSearched(res.searched);
      } catch {
        if (!cancelled) setGroups([]);
      } finally {
        if (!cancelled && keyRef.current === trackKey) setLoadedKey(trackKey);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [trackKey, fetchEquivalents]);

  // Esc 关闭
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="animate-fade-in fixed inset-0 z-[75] flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="关闭"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/45 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="音质与音源切换"
        className="relative flex max-h-[86vh] w-full max-w-[440px] flex-col overflow-hidden rounded-t-3xl bg-[var(--holo-surface)] shadow-[0_-8px_40px_rgba(20,24,48,0.22)] sm:rounded-3xl"
      >
        {/* 头部：曲目身份 + 当前播放源 */}
        <header className="flex shrink-0 items-start gap-3 border-b border-[var(--holo-border)] px-5 pb-3.5 pt-4">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-bold text-[var(--holo-text-strong)]">{track.name}</h2>
            <p className="truncate text-xs text-[var(--holo-text-subtle)]">
              {track.artist} · {track.album || "单曲"}
            </p>
          </div>
          <span
            className="mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold"
            style={{
              background: `${currentPlatform?.color ?? "#888"}14`,
              color: currentPlatform?.color ?? "#666",
            }}
            title={`当前播放源 · ${engine ? `引擎 ${engine}` : ""}`}
          >
            {currentPlatform?.short ?? track.platform} · {sourceName}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭面板"
             data-testid="quality-source-close"
            className="-mr-1 mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full p-1 text-[var(--holo-text-subtle)] active:scale-95 transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          {/* ===== 音质阶梯（对标 QQ：规格 + 一句话说明） ===== */}
          <section className="pt-4">
            <div className="mb-2 flex items-center gap-1.5">
              <Signal className="h-3.5 w-3.5 text-[var(--holo-red)]" />
              <h3 className="text-xs font-bold text-[var(--holo-text-strong)]">播放音质</h3>
              <span className="text-[10px] text-[var(--holo-text-subtle)]">
                当前实际 {liveQuality.toUpperCase()}
                {actualQuality && actualQuality !== quality ? "（已按音源可用度调整）" : ""}
              </span>
            </div>
            <div className="space-y-1.5">
              {QUALITY_OPTIONS.map((o) => {
                const spec = QUALITY_SPEC[o.value];
                const active = o.value === quality;
                return (
                  <button
                    key={o.value}
                     data-testid={`quality-option-${o.value}`}
                    type="button"
                    onClick={() => {
                      onQuality(o.value);
                      onClose();
                    }}
                    className={cx(
                      "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition",
                      active
                        ? "border-[var(--holo-red)]/35 bg-[var(--holo-surface-active)]"
                        : "border-[var(--holo-border)] bg-[var(--holo-surface)] hover:border-[var(--holo-border)] hover:bg-[var(--holo-surface-sunken)]"
                    )}
                    aria-pressed={active}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cx(
                            "text-[13px] font-bold",
                            active ? "text-[var(--holo-red)]" : "text-[var(--holo-text-strong)]"
                          )}
                        >
                          {o.label}
                        </span>
                        {liveQuality === o.value && (
                          <span className="rounded bg-emerald-50 px-1 py-px text-[9px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                            正在播放
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[10px] text-[var(--holo-text-subtle)]">
                        {spec ? `${spec.spec} · ${spec.note}` : "按音源实际可解析规格取流"}
                      </p>
                    </div>
                    {active && <Check className="h-4 w-4 shrink-0 text-[var(--holo-red)]" />}
                  </button>
                );
              })}
            </div>
          </section>

          {/* ===== 跨平台音源（聚合器独有：网易云/QQ 都没有的界面） ===== */}
          <section className="mt-6">
            <div className="mb-2 flex items-center gap-1.5">
              <Server className="h-3.5 w-3.5 text-[var(--holo-red)]" />
              <h3 className="text-xs font-bold text-[var(--holo-text-strong)]">切换音源平台</h3>
              <button
                type="button"
                onClick={() => {
                  setLoadedKey(null); // 立刻回到骨架态
                  void (async () => {
                    try {
                      const res = await fetchEquivalents();
                      setGroups(res.groups);
                      setErrors(res.errors);
                      setSearched(res.searched);
                    } catch {
                      setGroups([]);
                    } finally {
                      setLoadedKey(trackKey);
                    }
                  })();
                }}
                className="ml-auto flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] text-[var(--holo-text-subtle)] transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-red)]"
                title="重新搜索各平台同曲"
              >
                <RefreshCw className={cx("h-3 w-3", loading && "animate-spin")} />
                重新搜索
              </button>
            </div>
            <p className="mb-2.5 text-[10px] leading-relaxed text-[var(--holo-text-subtle)]">
              同一首歌在多个平台曲库收录时，可显式选择从哪个平台播放；切换后保留当前队列与播放进度。
              匹配口径：标题一致 · 歌手一致 · 时长吻合（翻唱 / Live / 伴奏会标注，不混为一谈）。
            </p>

            {/* 当前平台 */}
            <button
              type="button"
              disabled
              className="mb-1.5 flex w-full items-center gap-2.5 rounded-xl border border-[var(--holo-red)]/35 bg-[var(--holo-surface-active)] px-3 py-2.5 text-left"
            >
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold text-white"
                style={{ background: currentPlatform?.color ?? "#888" }}
              >
                {currentPlatform?.short?.slice(0, 2) ?? "·"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] font-bold text-[var(--holo-red)]">
                    {currentPlatform?.name ?? track.platform}
                  </span>
                  <span className="rounded bg-[var(--holo-red)] px-1.5 py-px text-[9px] font-bold text-white">
                    当前播放中
                  </span>
                </div>
                <p className="truncate text-[10px] text-[var(--holo-text-subtle)]">
                  {track.name} - {track.artist}
                </p>
              </div>
            </button>

            {loading && (
              <div className="space-y-1.5">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="flex h-[52px] items-center gap-2.5 rounded-xl border border-[var(--holo-border)] px-3"
                  >
                    <div className="h-7 w-7 shrink-0 animate-pulse rounded-lg bg-[var(--holo-surface-hover)]" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3 w-1/3 animate-pulse rounded bg-[var(--holo-surface-hover)]" />
                      <div className="h-2.5 w-1/2 animate-pulse rounded bg-[var(--holo-surface-hover)]" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!loading && groups.length === 0 && (
              <div className="rounded-xl border border-dashed border-[var(--holo-border)] px-3 py-4 text-center">
                <p className="text-xs font-semibold text-[var(--holo-text-muted)]">其他平台未找到同一首歌</p>
                <div className="mt-1 text-[10px] leading-relaxed text-[var(--holo-text-subtle)]">
                  {searched > 0
                    ? `已搜索各平台公开目录 ${searched} 条候选，均不满足「同曲」判定（可能是独家 / 未收录）`
                    : "各平台公开目录暂无结果，可在「设置中心 → 音源」检查音源授权"}
                  {Object.keys(errors).filter((k) => k !== "all").length > 0 && (
                    <p className="mt-1 text-[10px] text-[var(--holo-text-subtle)]">
                      {Object.entries(errors)
                        .filter(([k]) => k !== "all")
                        .map(([k, v]) => `${PLATFORM_MAP[k as keyof typeof PLATFORM_MAP]?.short ?? k}：${v}`)
                        .join("；")}
                    </p>
                  )}
                </div>
              </div>
            )}

            {!loading &&
              groups.map((g) => {
                const meta = PLATFORM_MAP[g.platform];
                const best = g.candidates[0];
                return (
                  <button
                    key={g.platform}
                    type="button"
                    onClick={() => onPlayTrack(best.track)}
                    className="group mb-1.5 flex w-full items-center gap-2.5 rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 py-2.5 text-left transition hover:border-[color-mix(in_srgb,#c20c0c_30%,transparent)] hover:bg-[var(--holo-surface-sunken)] active:scale-[0.99]"
                    title={`${best.reason}（匹配度 ${best.score}）`}
                  >
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold text-white"
                      style={{ background: meta?.color ?? "#888" }}
                    >
                      {meta?.short?.slice(0, 2) ?? "·"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-bold text-[var(--holo-text-strong)]">
                          {meta?.name ?? g.platform}
                        </span>
                        <span className="rounded bg-sky-50 px-1 py-px text-[9px] font-bold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                          匹配 {best.score}
                        </span>
                      </div>
                      <p className="truncate text-[10px] text-[var(--holo-text-subtle)]">
                        {best.track.name} - {best.track.artists.map((a) => a.name).join(" / ")} ·{" "}
                        {best.reason}
                      </p>
                    </div>
                    <Radio className="h-4 w-4 shrink-0 text-[var(--holo-text-subtle)] transition group-hover:text-[var(--holo-red)]" />
                  </button>
                );
              })}

            <p className="mt-2 flex items-center gap-1 text-[10px] text-[var(--holo-text-subtle)]">
              <SlidersHorizontal className="h-3 w-3" />
              换源会重新向对应平台解析直链（约 1-3 秒），音质档位保持当前选择
            </p>
            <p className="mt-1 text-[10px] text-[var(--holo-text-subtle)]">
              匹配阈值 {EQUIVALENT_THRESHOLD} 分（标题 + 歌手 + 时长 + 版本标签加权），未达标不展示。
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
