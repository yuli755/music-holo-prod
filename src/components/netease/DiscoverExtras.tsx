"use client";

import React, { useMemo } from "react";
import { Heart, Play, Sparkles, UserRound, Music2, Radio } from "lucide-react";
import type { RawPlatformTrack } from "@/types/music";
import HoloImage from "./HoloImage";
import { coreTitle } from "@/lib/identity";
import { useLocalDay } from "@/hooks/useLocalTime";
import type { StyleTag } from "./StyleChannels";
import type { ChartMetaView } from "./ChartTabs";

/* ============================================================
 * 发现页增强组件组（IA 重构新增）
 *  1. SimilarDiscover        —— 相似歌曲 · 相似艺人（以「当前播放/最近收听」为种子）
 *  2. StyleGuess             —— 猜你喜欢的「风格」歌曲
 *  3. RecommendedPlaylistRail —— 推荐歌单（真实榜单封面 + 风格配方卡）
 * ============================================================ */

const artistNames = (t: RawPlatformTrack) => t.artists.map((a) => a.name.trim()).filter(Boolean);

/** 名字字符集合（中文名以字符重合度近似相似度） */
const charSet = (s: string) => new Set(Array.from(coreTitle(s)));
function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let hit = 0;
  a.forEach((c) => {
    if (b.has(c)) hit += 1;
  });
  return hit / Math.min(a.size, b.size);
}

interface SimilarDiscoverProps {
  /** 种子曲目：当前播放 > 最近播放 > 收藏 > 热榜第一首 */
  seed: RawPlatformTrack | null;
  /** 候选池：收藏 ∪ 历史 ∪ 实时目录 */
  pool: RawPlatformTrack[];
  isPlaying: boolean;
  currentKey?: string;
  onPlay: (t: RawPlatformTrack, list: RawPlatformTrack[]) => void;
  onArtistClick: (name: string) => void;
  /** 窄栏变体：相似歌曲与相似艺人上下堆叠（用于右侧次级栏） */
  compact?: boolean;
}

/** 相似歌曲 + 相似艺人：完全基于本地信号（收藏/历史/目录）实时计算，无伪造数据 */
export function SimilarDiscover({ seed, pool, isPlaying, currentKey, onPlay, onArtistClick, compact = false }: SimilarDiscoverProps) {
  const { similarTracks, similarArtists } = useMemo(() => {
    if (!seed) return { similarTracks: [] as RawPlatformTrack[], similarArtists: [] as string[] };
    const seedKey = `${seed.platformId}:${seed.id}`;
    const seedArtistNorm = new Set(artistNames(seed).map((n) => coreTitle(n)));
    const seedTitleCore = coreTitle(seed.name);

    const scored = pool
      .filter((t) => `${t.platformId}:${t.id}` !== seedKey)
      .map((t) => {
        let score = 0;
        const artists = artistNames(t);
        // 同歌手强信号
        if (artists.some((a) => seedArtistNorm.has(coreTitle(a)))) score += 5;
        // 歌手名部分重合（乐队/组合/feat）
        artists.forEach((a) => (score += overlap(charSet(a), charSet(seed.artists[0]?.name ?? "")) * 1.5));
        // 同专辑
        if (seed.album?.name && t.album?.name === seed.album.name) score += 2;
        // 标题词重合（翻唱 / Live 版 / remix）
        if (seedTitleCore && coreTitle(t.name) && overlap(charSet(t.name), charSet(seed.name)) > 0.6) score += 1.5;
        return { track: t, score };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score);

    const tracks = scored.slice(0, 6).map((s) => s.track);

    // 相似艺人：与种子同框（合作曲）或名字字符相近
    const seedArtistRaw = new Set(artistNames(seed));
    const artistScore = new Map<string, number>();
    pool.forEach((t) => {
      const names = artistNames(t);
      const coAppear = names.some((n) => seedArtistRaw.has(n));
      names.forEach((n) => {
        if (seedArtistRaw.has(n)) return;
        let s = coAppear ? 3 : 0;
        seedArtistRaw.forEach((sa) => (s = Math.max(s, overlap(charSet(n), charSet(sa)) * 2)));
        if (s > 0.4) artistScore.set(n, Math.max(artistScore.get(n) ?? 0, s));
      });
    });
    const artists = Array.from(artistScore.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([n]) => n);

    return { similarTracks: tracks, similarArtists: artists };
  }, [seed, pool]);

  if (!seed || (similarTracks.length === 0 && similarArtists.length === 0)) return null;

  return (
    <div className={compact ? "space-y-3" : "grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"}>
      {/* 相似歌曲 */}
      {similarTracks.length > 0 && (
        <div className="holo-card overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-[var(--holo-border)] px-4 py-2.5 sm:px-5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-600">
                <Music2 className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
              </span>
              <h3 className={compact ? "truncate text-xs font-bold text-[var(--holo-text-strong)]" : "truncate text-sm font-bold text-[var(--holo-text-strong)]"}>
                相似歌曲
                <span className="ml-1.5 max-w-[120px] truncate align-baseline text-[10px] font-normal text-[var(--holo-text-subtle)]">
                  源于「{seed.name}」
                </span>
              </h3>
            </div>
            <button
              onClick={() => onPlay(similarTracks[0], similarTracks)}
              className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--holo-surface-hover)] px-3 py-1 text-[11px] font-semibold text-[var(--holo-text-muted)] transition hover:bg-[var(--holo-fill)] hover:text-white"
            >
              <Play className="h-3 w-3 fill-current" />
              连续播放
            </button>
          </div>
          <ul className="divide-y divide-[#f2f3f8]">
            {similarTracks.map((t, i) => {
              const key = `${t.platformId}:${t.id}`;
              const active = currentKey === key;
              return (
                <li key={key}>
                  <button
                    onClick={() => onPlay(t, similarTracks)}
                    className={`group flex w-full items-center gap-2.5 px-3 py-2 text-left transition hover:bg-[var(--holo-surface-hover)] ${
                      active ? "bg-[var(--holo-surface-active)]" : ""
                    }`}
                  >
                    <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg">
                      <HoloImage src={t.picUrl || t.album?.picUrl} alt={t.name} sizes="36px" />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100">
                        <Play className="h-3.5 w-3.5 fill-white text-white" />
                      </span>
                      {active && isPlaying && (
                        <span className="absolute bottom-0.5 left-0.5 flex h-2.5 items-end gap-[2px] rounded bg-black/40 px-0.5">
                          {[0, 1, 2].map((b) => (
                            <span key={b} className="eq-bar w-[2px] rounded-sm bg-white" style={{ animationDelay: `${b * 0.12}s` }} />
                          ))}
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-semibold text-[var(--holo-text-strong)] group-hover:text-[var(--holo-red)]">{t.name}</span>
                      <span className="block truncate text-[10px] text-[var(--holo-text-subtle)]">{artistNames(t).join(" / ")}</span>
                    </span>
                    <span className="shrink-0 text-[9px] text-[var(--holo-text-subtle)]">#{i + 1}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* 相似艺人 */}
      {similarArtists.length > 0 && (
        <div className="holo-card overflow-hidden rounded-2xl">
          <div className="flex items-center gap-2 border-b border-[var(--holo-border)] px-4 py-2.5 sm:px-5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-600">
              <UserRound className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
            </span>
            <h3 className={compact ? "text-xs font-bold text-[var(--holo-text-strong)]" : "text-sm font-bold text-[var(--holo-text-strong)]"}>相似艺人</h3>
            {!compact && <span className="ml-auto text-[10px] text-[var(--holo-text-subtle)]">点击查看歌手主页</span>}
          </div>
          <div className={compact ? "space-y-1 p-2" : "grid grid-cols-2 gap-1.5 p-3"}>
            {similarArtists.map((name) => (
              <button
                key={name}
                onClick={() => onArtistClick(name)}
                className="group flex w-full items-center gap-2 rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)]/70 px-2 py-1.5 text-left transition hover:-translate-y-0.5 hover:border-[var(--holo-red)]/40 hover:shadow-sm"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#ff9d9d] to-[var(--holo-red)] text-[12px] font-black text-white shadow-sm">
                  {name.slice(0, 1)}
                </span>
                <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-[var(--holo-text-strong)] group-hover:text-[var(--holo-red)]">{name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------- */

interface StyleGuessProps {
  styles: StyleTag[];
  /** 用户最常听的艺人（用于理由文案） */
  topArtistLabel: string | null;
  onSelectStyle: (tag: StyleTag) => void;
  /** 窄栏变体：双列布局（用于右侧次级栏） */
  compact?: boolean;
}

/** 猜你喜欢的「风格」歌曲：按日轮换的风格口味探测 */
export function StyleGuess({ styles, topArtistLabel, onSelectStyle, compact = false }: StyleGuessProps) {
  const day = useLocalDay();
  const rotated = useMemo(() => {
    if (!styles.length) return [];
    const start = day.seed % styles.length;
    return [...styles.slice(start), ...styles.slice(0, start)].slice(0, 6);
  }, [styles, day.seed]);

  return (
    <div className="holo-card overflow-hidden rounded-2xl p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between border-b border-[var(--holo-border)] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-100 text-violet-600">
            <Sparkles className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-[var(--holo-text-strong)]">猜你喜欢的「风格」歌曲</h3>
            <p className="text-[10px] text-[var(--holo-text-subtle)]">
              {topArtistLabel ? `因你常听 ${topArtistLabel} · 口味相近的曲风` : "今日口味探测 · 每天为你轮换"}
            </p>
          </div>
        </div>
      </div>
      <div className={compact ? "grid grid-cols-2 gap-2" : "grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"}>
        {rotated.map((tag, i) => (
          <button
            key={tag.id}
            onClick={() => onSelectStyle(tag)}
            className={`group relative overflow-hidden rounded-xl p-3 text-left text-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md ${
              i === 0 ? "ring-2 ring-[var(--holo-red)]/40" : ""
            }`}
            style={{
              background: `linear-gradient(135deg, ${tag.gradient.split(" ")[0].replace("from-[", "").replace("]", "")}, ${tag.gradient
                .split(" ")[1]
                .replace("to-[", "")
                .replace("]", "")})`,
            }}
          >
            {i === 0 && (
              <span className="absolute right-1.5 top-1.5 rounded-full bg-white/25 px-1.5 py-0.5 text-[8px] font-bold backdrop-blur">
                今日主推
              </span>
            )}
            <span className="block text-xs font-black tracking-wide drop-shadow-sm">{tag.name}</span>
            <span className="mt-1.5 flex items-center gap-1 text-[9px] text-white/85">
              <Radio className="h-2.5 w-2.5" />
              {tag.tagline}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- */

interface RecommendedPlaylistRailProps {
  charts: ChartMetaView[];
  nickname: string;
  accent?: string;
  onOpenChart: (chartId: string) => void;
  /** 窄栏变体：横向小卡列表（用于右侧次级栏） */
  compact?: boolean;
  /** 收藏集合（sourceId 列表）与收藏切换（P2：歌单一键收藏） */
  favChartIds?: Set<string>;
  onToggleFavChart?: (chart: ChartMetaView) => void;
}

/** 推荐歌单：以实时榜单封面为真实素材的「歌单广场」入口 */
export function RecommendedPlaylistRail({ charts, nickname, accent = "var(--holo-red)", onOpenChart, compact = false, favChartIds, onToggleFavChart }: RecommendedPlaylistRailProps) {
  if (compact && charts.length === 0) {
    // 榜单加载中：渲染骨架占位，保证右栏双卡结构从首帧起完整可见
    return (
        <div className="holo-card overflow-hidden rounded-2xl">
          <div className="flex items-center gap-2 border-b border-[var(--holo-border)] px-3.5 py-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--holo-surface-hover)] text-[var(--holo-text-subtle)]">
              <Radio className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-xs font-bold text-[var(--holo-text-subtle)]">推荐歌单</h3>
            <span className="ml-auto h-2.5 w-10 animate-pulse rounded bg-[var(--holo-surface-hover)]" />
          </div>
          <div className="space-y-1 p-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-2.5 rounded-xl p-1.5">
                <span className="h-11 w-11 shrink-0 animate-pulse rounded-lg bg-[var(--holo-surface-hover)]" />
                <span className="flex-1 space-y-1.5">
                  <span className="block h-2.5 w-3/4 animate-pulse rounded bg-[var(--holo-surface-hover)]" />
                  <span className="block h-2 w-1/2 animate-pulse rounded bg-[var(--holo-surface-hover)]" />
                </span>
              </div>
            ))}
          </div>
        </div>
      );
    }
  const cards = charts.slice(0, 6);
  if (compact) {
    return (
      <div className="holo-card overflow-hidden rounded-2xl">
        <div className="flex items-center gap-2 border-b border-[var(--holo-border)] px-3.5 py-2.5">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white shadow-sm"
            style={{ background: `linear-gradient(135deg, ${accent}, #7b67ad)` }}
          >
            <Radio className="h-3.5 w-3.5" />
          </span>
          <h3 className="text-xs font-bold text-[var(--holo-text-strong)]">推荐歌单</h3>
          <span className="ml-auto text-[9px] text-[var(--holo-text-subtle)]">每日更新</span>
        </div>
        <div className="space-y-1 p-2">
          {cards.map((c) => (
            <div
              key={c.id}
              role="button"
              tabIndex={0}
              onClick={() => onOpenChart(c.id)}
              onKeyDown={(e) => { if (e.key === "Enter") { onOpenChart(c.id); } }}
              className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl p-1.5 text-left transition hover:bg-[var(--holo-surface-hover)]"
              aria-label={`打开歌单 ${c.name}`}
            >
              <span className="relative block h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-[#e8eaf2] to-[#d5d8e6] shadow-sm">
                {c.cover ? (
                  <HoloImage src={c.cover} alt={c.name} sizes="44px" className="transition duration-500 group-hover:scale-110" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#3d4160] to-[#7b67ad] text-white/80">
                    <Music2 className="h-4 w-4" />
                  </span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-semibold text-[var(--holo-text-strong)] transition group-hover:text-[var(--holo-red)]">{c.name}</span>
                <span className="block truncate text-[9px] text-[var(--holo-text-subtle)]">{c.updateFrequency ?? "实时更新"}</span>
              </span>
              <Play className="h-3 w-3 shrink-0 fill-current text-[var(--holo-text-subtle)] transition group-hover:text-[var(--holo-red)]" />
              {onToggleFavChart && (
                <button
                  onClick={(e) => { e.stopPropagation(); onToggleFavChart(c); }}
                  aria-label={favChartIds?.has(c.id) ? "取消收藏歌单" : "收藏歌单"}
                  title={favChartIds?.has(c.id) ? "取消收藏" : "收藏歌单"}
                  className={`shrink-0 rounded-full p-1 transition hover:scale-110 ${favChartIds?.has(c.id) ? "text-[var(--holo-red)]" : "text-[var(--holo-text-subtle)] hover:text-[var(--holo-red)]"}`}
                >
                  <Heart className={`h-3.5 w-3.5 ${favChartIds?.has(c.id) ? "fill-current" : ""}`} />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="holo-card overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between border-b border-[var(--holo-border)] px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
            style={{ background: `linear-gradient(135deg, ${accent}, #7b67ad)` }}
          >
            <Radio className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-[var(--holo-text-strong)]">推荐歌单</h3>
            <p className="text-[10px] text-[var(--holo-text-subtle)]">{nickname} · 每日更新的精选曲目合集</p>
          </div>
        </div>
        <span className="text-[10px] text-[var(--holo-text-subtle)]">点击载入完整歌单</span>
      </div>
      <div className="grid grid-cols-3 gap-2.5 p-3 sm:grid-cols-6 sm:gap-3">
        {cards.map((c) => (
          <button key={c.id} onClick={() => onOpenChart(c.id)} className="group text-left" aria-label={`打开歌单 ${c.name}`}>
            <div className="relative aspect-square overflow-hidden rounded-xl bg-gradient-to-br from-[#e8eaf2] to-[#d5d8e6] shadow-sm transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lg">
              {c.cover ? (
                <HoloImage src={c.cover} alt={c.name} sizes="(max-width: 640px) 30vw, 150px" className="transition duration-500 group-hover:scale-110" />
              ) : (
                <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#3d4160] to-[#7b67ad] text-white/80">
                  <Music2 className="h-7 w-7" />
                </span>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
              <span className="absolute left-1.5 top-1.5 rounded bg-black/35 px-1.5 py-0.5 text-[8px] font-semibold text-white/90 backdrop-blur">
                歌单
              </span>
              <span className="absolute bottom-1.5 right-1.5 flex h-7 w-7 translate-y-1 items-center justify-center rounded-full bg-[var(--holo-fill)] text-white opacity-0 shadow-lg transition duration-300 group-hover:translate-y-0 group-hover:opacity-100">
                <Play className="h-3 w-3 fill-current" />
              </span>
            </div>
            <p className="mt-1.5 truncate text-[11px] font-semibold text-[var(--holo-text-strong)] transition group-hover:text-[var(--holo-red)]">{c.name}</p>
            <p className="truncate text-[10px] text-[var(--holo-text-subtle)]">{c.updateFrequency ?? "实时更新"}</p>
          </button>
        ))}
      </div>
    </div>
  );
}
