"use client";

import React, { useEffect, useState } from "react";
import { Radio, Sparkles, RefreshCw, ChevronLeft, ChevronRight, Headphones, Play } from "lucide-react";
import type { SquarePlaylist } from "./PlaylistSquare";
import HoloImage from "./HoloImage";
import { catalogService } from "@/lib/services";

interface StyleSquareProps {
  onSelectPlaylist: (playlist: SquarePlaylist) => void;
  onQuickPlay?: (playlistId: string) => void;
}

const STYLE_LIST = [
  { id: "流行", name: "流行", desc: "流行金曲 · 抓耳旋律与时代原声", color: "from-pink-500 to-rose-600" },
  { id: "摇滚", name: "摇滚", desc: "热血呐喊 · 撕裂电吉他与澎湃鼓点", color: "from-red-600 to-amber-600" },
  { id: "民谣", name: "民谣", desc: "一把木吉他 · 唱尽人间烟火与故事", color: "from-amber-500 to-emerald-600" },
  { id: "电子", name: "电子", desc: "未来合成器 · 赛博迷幻低音轰鸣", color: "from-cyan-500 to-blue-600" },
  { id: "说唱", name: "说唱", desc: "节奏押韵 · 真实表达与纯正律动", color: "from-violet-600 to-purple-800" },
  { id: "古风", name: "古风", desc: "丝竹清幽 · 诗意江湖与东方雅韵", color: "from-emerald-600 to-teal-700" },
  { id: "轻音乐", name: "轻音乐", desc: "放空心绪 · 钢琴提琴与自然流淌", color: "from-sky-400 to-indigo-500" },
  { id: "影视原声", name: "影视原声", desc: "荧幕感动 · 铭刻经典情节与回忆", color: "from-indigo-500 to-purple-600" },
  { id: "ACG", name: "ACG", desc: "次元穿梭 · 燃曲与治愈二次元原声", color: "from-orange-400 to-pink-500" },
  { id: "爵士", name: "爵士", desc: "微醺摇摆 · 萨克斯与即兴律动", color: "from-amber-600 to-yellow-700" },
  { id: "古典", name: "古典", desc: "百年巨匠 · 交响史诗与灵魂共振", color: "from-stone-600 to-slate-800" },
  { id: "治愈", name: "治愈", desc: "温柔抚慰 · 晚安好梦与心灵栖息", color: "from-teal-400 to-cyan-600" },
];

function formatCount(n: number) {
  if (!n) return "0";
  if (n >= 100000000) return `${(n / 100000000).toFixed(1)}亿`;
  if (n >= 10000) return `${Math.floor(n / 10000)}万`;
  return String(n);
}

export default function StyleSquare({ onSelectPlaylist, onQuickPlay }: StyleSquareProps) {
  const [activeStyle, setActiveStyle] = useState(STYLE_LIST[0]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [playlists, setPlaylists] = useState<SquarePlaylist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const limit = 18;
  const maxPage = Math.max(1, Math.ceil(total / limit));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await catalogService.playlistSquare(activeStyle.id, page, limit);
        if (!cancelled) {
          if (result.ok) {
            setPlaylists(result.data.playlists);
            setTotal(result.data.total || result.data.playlists.length);
          } else {
            throw new Error(result.error?.detail || "获取风格内容失败");
          }
        }
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : "获取风格内容失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeStyle, page, reloadTick]);

  return (
    <div className="space-y-5">
      {/* 头部标题与风格分类页签 */}
      <div className="space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 text-white shadow-sm">
              <Radio className="h-4 w-4" />
            </span>
            <h2 className="text-lg font-black tracking-tight text-[var(--holo-text-strong)]">风格大厅</h2>
            <span className="text-xs text-[var(--holo-text-subtle)]">· 按音乐流派探索世界</span>
          </div>

          <button
            onClick={() => setReloadTick((t) => t + 1)}
            className="flex items-center gap-1 text-xs text-[var(--holo-text-subtle)] hover:text-[var(--holo-red)] transition"
            title="刷新内容"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>刷新</span>
          </button>
        </div>

        {/* 风格横向标签栏 */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
          {STYLE_LIST.map((style) => {
            const active = activeStyle.id === style.id;
            return (
              <button
                key={style.id}
                onClick={() => {
                  setActiveStyle(style);
                  setPage(1);
                }}
                className={`flex h-7 shrink-0 items-center rounded-full px-3 text-xs font-medium transition ${
                  active
                    ? "bg-[var(--holo-fill)] font-bold text-white shadow-sm"
                    : "border border-[var(--holo-border)] bg-[var(--holo-surface)]/70 text-[var(--holo-text-muted)] hover:border-[var(--holo-red)]/35 hover:text-[var(--holo-text-strong)]"
                }`}
              >
                {style.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* 风格 Banner 氛围卡 */}
      <div
        className={`relative overflow-hidden rounded-2xl bg-gradient-to-r ${activeStyle.color} p-5 text-white shadow-md`}
      >
        <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
        <div className="relative z-10 flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-white/20 px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase">
              GENRE
            </span>
            <h3 className="text-xl font-black">{activeStyle.name}</h3>
          </div>
          <p className="text-xs text-white/90 font-medium">{activeStyle.desc}</p>
        </div>
      </div>

      {/* 风格歌单矩阵 */}
      {loading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="animate-pulse space-y-2">
              <div className="aspect-square w-full rounded-2xl bg-[var(--holo-surface-hover)]" />
              <div className="h-3.5 w-4/5 rounded bg-[var(--holo-surface-hover)]" />
              <div className="h-2.5 w-1/2 rounded bg-[var(--holo-surface-hover)]" />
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
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {playlists.map((pl) => (
              <div
                key={pl.id}
                onClick={() => onSelectPlaylist(pl)}
                className="group relative flex cursor-pointer flex-col space-y-2 transition-transform duration-200 hover:-translate-y-1"
              >
                {/* 封面容器 */}
                <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-[var(--holo-surface-hover)] shadow-xs group-hover:shadow-md transition">
                  <HoloImage
                    src={pl.cover}
                    alt={pl.name}
                    sizes="(max-width: 640px) 45vw, (max-width: 1024px) 25vw, 16vw"
                  />

                  {/* 播放量微章 */}
                  <div className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-medium text-white/95 backdrop-blur-md">
                    <Headphones className="h-2.5 w-2.5 text-white/85" />
                    <span>{formatCount(pl.playCount)}</span>
                  </div>

                  {/* 悬停一键播放按钮 */}
                  {onQuickPlay && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickPlay(pl.id);
                      }}
                      className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--holo-fill)] text-white opacity-0 shadow-lg transition-all duration-200 hover:scale-110 group-hover:opacity-100"
                      title="立即播放歌单"
                    >
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                    </button>
                  )}
                </div>

                {/* 标题 */}
                <h3 className="line-clamp-2 text-xs font-semibold leading-snug text-[var(--holo-text-strong)] group-hover:text-[var(--holo-red)] transition">
                  {pl.name}
                </h3>
              </div>
            ))}
          </div>

          {/* 分页控制栏 */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--holo-border)]">
            <span className="text-xs text-[var(--holo-text-subtle)]">
              共找到 <b className="font-semibold text-[var(--holo-text-strong)]">{total}</b> 个【{activeStyle.name}】相关歌单 · 第 {page} / {maxPage} 页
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
