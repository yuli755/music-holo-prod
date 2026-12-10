"use client";

import React, { useMemo } from "react";
import { Heart, Play, Sparkles, TrendingUp, User } from "lucide-react";
import type { RawPlatformTrack } from "@/types/music";
import HoloImage from "./HoloImage";

interface PersonalizedRecsProps {
  /** 当前可推荐的曲目池（来自实时目录） */
  catalog: RawPlatformTrack[];
  /** 用户播放历史 */
  history: RawPlatformTrack[];
  /** 用户收藏 */
  favorites: RawPlatformTrack[];
  isPlaying: boolean;
  onPlay: (track: RawPlatformTrack, index: number) => void;
  onOpenArtist: (name: string) => void;
}

/** 从曲目提取歌手名列表 */
const artistsOf = (t: RawPlatformTrack) => t.artists.map((a) => a.name.trim()).filter(Boolean);

/**
 * 个性化推荐（网易云「私人FM / 猜你喜欢」）
 *
 * 信号来源（按权重）：
 *  1. 收藏的歌手（权重 3）—— 用户主动表达偏好
 *  2. 听过的歌手（权重 1）—— 被动收听行为
 *  3. 收藏专辑（权重 2）
 *
 * 推荐规则：
 *  - 对目录池内每首曲目打分：score = Σ(歌手命中权重) + 专辑命中权重
 *  - 命中 >0 的曲目按分数降序作为「猜你喜欢」
 *  - 已收藏 / 已听过的曲目降权，优先推新歌
 *  - 信号不足（冷启动）时回退为热度顺序
 */
export default function PersonalizedRecs({
  catalog,
  history,
  favorites,
  isPlaying,
  onPlay,
  onOpenArtist,
}: PersonalizedRecsProps) {
  const { recs, topArtists, isColdStart } = useMemo(() => {
    const artistWeight = new Map<string, number>();
    const albumWeight = new Map<string, number>();

    // 收藏：强信号
    favorites.forEach((t) => {
      artistsOf(t).forEach((n) => artistWeight.set(n, (artistWeight.get(n) ?? 0) + 3));
      if (t.album?.name) albumWeight.set(t.album.name, (albumWeight.get(t.album.name) ?? 0) + 2);
    });
    // 历史：弱信号
    history.forEach((t) => {
      artistsOf(t).forEach((n) => artistWeight.set(n, (artistWeight.get(n) ?? 0) + 1));
    });

    const seen = new Set<string>();
    favorites.concat(history).forEach((t) => seen.add(`${t.platformId}:${t.id}`));

    const scored = catalog
      .filter((t) => t.id)
      .map((t) => {
        let score = 0;
        artistsOf(t).forEach((n) => (score += artistWeight.get(n) ?? 0));
        if (t.album?.name) score += albumWeight.get(t.album.name) ?? 0;
        // 已听/已收藏降权，优先探索新内容
        if (seen.has(`${t.platformId}:${t.id}`)) score -= 2;
        return { track: t, score };
      });

    const matched = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
    const picks = (matched.length >= 4 ? matched : scored.slice().sort((a, b) => b.score - a.score))
      .slice(0, 6)
      .map((s) => s.track);

    const top = Array.from(artistWeight.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name]) => name);

    return { recs: picks, topArtists: top, isColdStart: matched.length < 4 };
  }, [catalog, history, favorites]);

  if (recs.length === 0) return null;

  return (
    <div className="holo-card overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between border-b border-[var(--holo-border)] px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-sm ${
              isColdStart
                ? "bg-gradient-to-br from-[#a8c0ff] to-[#7fa0e8]"
                : "bg-gradient-to-br from-[#ff9d9d] to-[#e84b61]"
            }`}
          >
            {isColdStart ? <TrendingUp className="h-4 w-4" /> : <User className="h-4 w-4" />}
          </span>
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 text-sm font-bold tracking-tight text-[var(--holo-text-strong)]">
              {isColdStart ? "热门精选" : "猜你喜欢"}
              {!isColdStart && <Sparkles className="h-3 w-3 text-[var(--holo-secondary)]" />}
            </h2>
            <p className="truncate text-[10px] text-[var(--holo-text-subtle)]">
              {isColdStart
                ? `还没有足够的收听记录 · 先从热门开始，收藏后推荐会更准`
                : topArtists.length > 0
                ? `因你听过 ${topArtists.slice(0, 2).join("、")} 等歌手推荐`
                : "基于你的收听与收藏习惯"}
            </p>
          </div>
        </div>
        <button
          onClick={() => onPlay(recs[0], 0)}
          className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--holo-surface-hover)] px-3.5 py-1.5 text-[11px] font-semibold text-[var(--holo-text-muted)] transition hover:bg-[var(--holo-fill)] hover:text-white"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          播放
        </button>
      </div>

      {/* 网易云推荐歌单式封面卡片网格 */}
      <div className="grid grid-cols-3 gap-2.5 p-3 sm:grid-cols-6 sm:gap-3">
        {recs.map((t, i) => (
          <div
            key={`${t.platformId}-${t.id}-${i}`}
            className="group cursor-pointer text-left"
            onClick={() => onPlay(t, i)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onPlay(t, i);
              }
            }}
            aria-label={`播放 ${t.name}`}
          >
            <div className="relative aspect-square overflow-hidden rounded-xl bg-gradient-to-br from-[#e8eaf2] to-[#d5d8e6] shadow-sm transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lg">
              <HoloImage
                src={t.picUrl || t.album?.picUrl}
                alt={t.name}
                sizes="(max-width: 640px) 30vw, 140px"
                className="transition duration-500 group-hover:scale-110"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
              {i === 0 && isPlaying && (
                <span className="absolute bottom-1.5 left-1.5 flex h-3 items-end gap-[2px]">
                  {[0, 1, 2].map((b) => (
                    <span
                      key={b}
                      className="eq-bar w-[2.5px] rounded-sm bg-white"
                      style={{ animationDelay: `${b * 0.12}s` }}
                    />
                  ))}
                </span>
              )}
              <span className="absolute bottom-1.5 right-1.5 flex h-7 w-7 translate-y-1 items-center justify-center rounded-full bg-[var(--holo-fill)] text-white opacity-0 shadow-lg transition duration-300 group-hover:translate-y-0 group-hover:opacity-100">
                <Play className="h-3 w-3 fill-current" />
              </span>
              {favorites.some((f) => f.id === t.id && f.platformId === t.platformId) && (
                <Heart className="absolute left-1.5 top-1.5 h-3 w-3 fill-white/90 text-white/90" />
              )}
            </div>
            <p className="mt-1.5 truncate text-[11px] font-semibold text-[var(--holo-text-muted)] transition group-hover:text-[var(--holo-red)]">
              {t.name}
            </p>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onOpenArtist(t.artists[0]?.name ?? "");
              }}
              className="block w-full truncate text-left text-[10px] text-[var(--holo-text-subtle)] transition hover:text-[var(--holo-red)] hover:underline"
            >
              {t.artists.map((a) => a.name).join(" / ")}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
