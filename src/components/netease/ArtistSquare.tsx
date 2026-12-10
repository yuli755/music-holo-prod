"use client";

import React, { useEffect, useState } from "react";
import { Users, Sparkles, RefreshCw, ChevronLeft, ChevronRight, Music2, Disc3 } from "lucide-react";
import HoloImage from "./HoloImage";
import { catalogService } from "@/lib/services";

export interface SquareArtist {
  id: string;
  name: string;
  picUrl: string;
  musicSize: number;
  albumSize: number;
  alias?: string[];
}

interface ArtistSquareProps {
  onSelectArtist: (artistName: string) => void;
}

const ARTIST_CATEGORIES = [
  { id: "top", label: "全部热门" },
  { id: "1001", label: "华语男歌手" },
  { id: "1002", label: "华语女歌手" },
  { id: "1003", label: "华语乐队/组合" },
  { id: "2001", label: "欧美男歌手" },
  { id: "2002", label: "欧美女歌手" },
  { id: "2003", label: "欧美乐队/组合" },
  { id: "6001", label: "日本歌手" },
  { id: "7001", label: "韩国歌手" },
];

export default function ArtistSquare({ onSelectArtist }: ArtistSquareProps) {
  const [activeCategory, setActiveCategory] = useState("top");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [artists, setArtists] = useState<SquareArtist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const limit = 24;
  const maxPage = Math.max(1, Math.ceil(total / limit));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await catalogService.artistSquare(activeCategory, page, limit);
        if (!cancelled) {
          if (result.ok) {
            setArtists(result.data.artists);
            setTotal(result.data.total || result.data.artists.length);
          } else {
            throw new Error(result.error?.detail || "获取歌手列表失败");
          }
        }
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : "获取歌手列表失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeCategory, page, reloadTick]);

  return (
    <div className="space-y-5">
      {/* 头部标题与分类页签 */}
      <div className="space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-rose-500 text-white shadow-sm">
              <Users className="h-4 w-4" />
            </span>
            <h2 className="text-lg font-black tracking-tight text-[var(--holo-text-strong)]">歌手专区</h2>
            <span className="text-xs text-[var(--holo-text-subtle)]">· 华语欧美日韩全明星收录</span>
          </div>

          <button
            onClick={() => setReloadTick((t) => t + 1)}
            className="flex items-center gap-1 text-xs text-[var(--holo-text-subtle)] hover:text-[var(--holo-red)] transition"
            title="刷新歌手列表"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>刷新</span>
          </button>
        </div>

        {/* 分类胶囊标签栏 */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
          {ARTIST_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => {
                  setActiveCategory(cat.id);
                  setPage(1);
                }}
                className={`flex h-7 shrink-0 items-center rounded-full px-3 text-xs font-medium transition ${
                  active
                    ? "bg-[var(--holo-fill)] font-bold text-white shadow-sm"
                    : "border border-[var(--holo-border)] bg-[var(--holo-surface)]/70 text-[var(--holo-text-muted)] hover:border-[var(--holo-red)]/35 hover:text-[var(--holo-text-strong)]"
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 歌手网格卡片 */}
      {loading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="animate-pulse space-y-2.5 flex flex-col items-center p-3 rounded-2xl bg-[var(--holo-surface)]/40">
              <div className="h-24 w-24 rounded-full bg-[var(--holo-surface-hover)]" />
              <div className="h-3.5 w-20 rounded bg-[var(--holo-surface-hover)]" />
              <div className="h-2.5 w-14 rounded bg-[var(--holo-surface-hover)]" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="flex min-h-[220px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--holo-border)] p-6 text-center">
          <p className="text-xs text-[var(--holo-text-subtle)]">{error}</p>
          <button
            onClick={() => setReloadTick((t) => t + 1)}
            className="mt-3 rounded-full bg-[var(--holo-fill)] px-4 py-1.5 text-xs font-semibold text-white shadow-sm"
          >
            重试
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 sm:gap-4">
            {artists.map((artist) => (
              <div
                key={artist.id}
                onClick={() => onSelectArtist(artist.name)}
                className="group relative flex cursor-pointer flex-col items-center rounded-2xl border border-transparent bg-[var(--holo-surface)]/60 p-3.5 text-center shadow-2xs transition-all duration-300 hover:-translate-y-1 hover:border-[var(--holo-border)] hover:bg-[var(--holo-surface)] hover:shadow-md"
              >
                {/* 歌手头像（圆角大头像） */}
                <div className="relative mb-2.5 aspect-square w-24 sm:w-28 overflow-hidden rounded-full border-2 border-[var(--holo-surface)] bg-[var(--holo-surface-hover)] shadow-sm transition-transform duration-300 group-hover:scale-105">
                  <HoloImage
                    src={artist.picUrl}
                    alt={artist.name}
                    sizes="(max-width: 640px) 100px, 112px"
                  />
                </div>

                {/* 歌手名字 */}
                <h3 className="line-clamp-1 w-full text-xs font-bold text-[var(--holo-text-strong)] transition group-hover:text-[var(--holo-red)]">
                  {artist.name}
                </h3>

                {/* 歌曲与专辑规模 */}
                <div className="mt-1 flex items-center justify-center gap-2 text-[10px] text-[var(--holo-text-subtle)]">
                  {artist.musicSize > 0 && (
                    <span className="flex items-center gap-0.5">
                      <Music2 className="h-2.5 w-2.5 opacity-70" />
                      {artist.musicSize} 首
                    </span>
                  )}
                  {artist.albumSize > 0 && (
                    <span className="flex items-center gap-0.5">
                      <Disc3 className="h-2.5 w-2.5 opacity-70" />
                      {artist.albumSize} 辑
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* 分页控制栏 */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--holo-border)]">
            <span className="text-xs text-[var(--holo-text-subtle)]">
              共收录 <b className="font-semibold text-[var(--holo-text-strong)]">{total}</b> 位歌手 · 第 {page} / {maxPage} 页
            </span>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  setPage((p) => Math.max(1, p - 1));
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                disabled={page <= 1 || loading}
                className="holo-button flex h-8 items-center gap-1 rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 text-xs font-semibold text-[var(--holo-text-muted)] shadow-2xs hover:bg-[var(--holo-surface-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>上一页</span>
              </button>

              <div className="hidden sm:flex items-center gap-1 px-1">
                {Array.from({ length: Math.min(5, maxPage) }, (_, i) => {
                  let pNum = i + 1;
                  if (maxPage > 5) {
                    if (page > 3) pNum = page - 2 + i;
                    if (pNum > maxPage) pNum = maxPage - (4 - i);
                  }
                  const active = pNum === page;
                  return (
                    <button
                      key={pNum}
                      onClick={() => {
                        setPage(pNum);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      className={`flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold transition ${
                        active
                          ? "bg-[var(--holo-fill)] text-white shadow-xs"
                          : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)]"
                      }`}
                    >
                      {pNum}
                    </button>
                  );
                })}
              </div>

              <button
                onClick={() => {
                  setPage((p) => Math.min(maxPage, p + 1));
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                disabled={page >= maxPage || loading}
                className="holo-button flex h-8 items-center gap-1 rounded-xl border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 text-xs font-semibold text-[var(--holo-text-muted)] shadow-2xs hover:bg-[var(--holo-surface-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>下一页</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
