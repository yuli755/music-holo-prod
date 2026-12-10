"use client";

import React, { useEffect, useState } from "react";
import {
  Play,
  PlayCircle,
  Headphones,
  Sparkles,
  User,
  RefreshCw,
  ArrowLeft,
  Download,
  ListPlus,
  Share2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { RawPlatformTrack } from "@/types/music";
import HoloImage from "./HoloImage";
import TrackList from "./TrackList";
import { catalogService } from "@/lib/services";

export interface SquarePlaylist {
  id: string;
  name: string;
  cover: string;
  playCount: number;
  trackCount: number;
  creator: {
    nickname: string;
    avatar: string;
  };
  description?: string;
  tags?: string[];
}

interface PlaylistSquareProps {
  onSelectPlaylist: (playlist: SquarePlaylist) => void;
  onQuickPlay?: (playlistId: string) => void;
}

const CATEGORIES = [
  "全部",
  "华语",
  "流行",
  "摇滚",
  "民谣",
  "电子",
  "轻音乐",
  "影视原声",
  "ACG",
  "说唱",
  "古风",
  "治愈",
  "学习",
  "夜晚",
];

function formatCount(n: number) {
  if (!n) return "0";
  if (n >= 100000000) return `${(n / 100000000).toFixed(1)}亿`;
  if (n >= 10000) return `${Math.floor(n / 10000)}万`;
  return String(n);
}

export default function PlaylistSquare({ onSelectPlaylist, onQuickPlay }: PlaylistSquareProps) {
  const [activeCat, setActiveCat] = useState("全部");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [playlists, setPlaylists] = useState<SquarePlaylist[]>([]);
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
        const result = await catalogService.playlistSquare(activeCat, page, limit);
        if (!cancelled) {
          if (result.ok) {
            setPlaylists(result.data.playlists);
            setTotal(result.data.total || result.data.playlists.length);
          } else {
            throw new Error(result.error?.detail || "获取歌单失败");
          }
        }
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : "获取歌单失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeCat, page, reloadTick]);

  return (
    <div className="space-y-5">
      {/* 头部标题与分类页签 */}
      <div className="space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff3366] to-[var(--holo-red)] text-white shadow-sm">
              <Sparkles className="h-4 w-4" />
            </span>
            <h2 className="text-lg font-black tracking-tight text-[var(--holo-text-strong)]">歌单广场</h2>
            <span className="text-xs text-[var(--holo-text-subtle)]">· 精选各风格热门歌单</span>
          </div>

          <button
            onClick={() => setReloadTick((t) => t + 1)}
            className="flex items-center gap-1 text-xs text-[var(--holo-text-subtle)] hover:text-[var(--holo-red)] transition"
            title="刷新歌单"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>刷新</span>
          </button>
        </div>

        {/* 分类胶囊标签栏 */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
          {CATEGORIES.map((cat) => {
            const active = activeCat === cat;
            return (
              <button
                key={cat}
                onClick={() => {
                  setActiveCat(cat);
                  setPage(1);
                }}
                className={`flex h-7 shrink-0 items-center rounded-full px-3 text-xs font-medium transition ${
                  active
                    ? "bg-[var(--holo-fill)] font-bold text-white shadow-sm"
                    : "border border-[var(--holo-border)] bg-[var(--holo-surface)]/70 text-[var(--holo-text-muted)] hover:border-[var(--holo-red)]/35 hover:text-[var(--holo-text-strong)]"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* 歌单网格卡片 */}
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

                {/* 创建者 */}
                {pl.creator?.nickname && (
                  <p className="flex items-center gap-1 truncate text-[10px] text-[var(--holo-text-subtle)]">
                    <User className="h-2.5 w-2.5 shrink-0 opacity-70" />
                    <span className="truncate">{pl.creator.nickname}</span>
                  </p>
                )}
              </div>
            ))}
          </div>

          {/* 分页控制栏 */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--holo-border)]">
            <span className="text-xs text-[var(--holo-text-subtle)]">
              共找到 <b className="font-semibold text-[var(--holo-text-strong)]">{total}</b> 个歌单 · 第 {page} / {maxPage} 页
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

              {/* 紧凑页码胶囊 */}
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

/** 公开歌单详情展示组件 */
export function PublicPlaylistDetail({
  playlistId,
  initialInfo,
  onBack,
  onPlayAll,
  onPlayTrack,
  onToggleFav,
  favKeys,
  currentKey,
  isPlaying,
  onImport,
}: {
  playlistId: string;
  initialInfo?: SquarePlaylist | null;
  onBack: () => void;
  onPlayAll: (tracks: RawPlatformTrack[]) => void;
  onPlayTrack: (track: RawPlatformTrack, index: number) => void;
  onToggleFav: (track: RawPlatformTrack) => void;
  favKeys: Set<string>;
  currentKey?: string;
  isPlaying: boolean;
  onImport?: (playlistId: string) => void;
}) {
  const [detail, setDetail] = useState<{
    id: string;
    name: string;
    cover: string;
    description?: string;
    playCount: number;
    trackCount: number;
    tags?: string[];
    creator?: { nickname: string; avatar: string };
    tracks: RawPlatformTrack[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** 重试用：失败后自增，重新拉取详情（不重载页面、不退出当前详情） */
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await catalogService.playlistDetail(playlistId);
        if (!cancelled) {
          if (result.ok && result.data) setDetail(result.data);
          else throw new Error(result.error?.detail || "获取歌单详情失败");
        }
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : "获取歌单详情失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [playlistId, retryNonce]);

  const name = detail?.name || initialInfo?.name || "歌单详情";
  const cover = detail?.cover || initialInfo?.cover || "";
  const tracks = detail?.tracks || [];
  const playCount = detail?.playCount || initialInfo?.playCount || 0;
  const creator = detail?.creator || initialInfo?.creator;
  const tags = detail?.tags || initialInfo?.tags || [];
  const description = detail?.description || initialInfo?.description;

  return (
    <div className="space-y-4">
      {/* 顶部返回导航栏 */}
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="holo-button flex items-center gap-1.5 rounded-full border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--holo-text-muted)] shadow-xs hover:border-[var(--holo-red)]/40 hover:text-[var(--holo-text-strong)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回歌单广场</span>
        </button>

        {onImport && (
          <button
            onClick={() => onImport(playlistId)}
            className="holo-button flex items-center gap-1.5 rounded-full bg-[var(--holo-red)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--holo-red)] hover:bg-[var(--holo-red)]/20"
            title="将该歌单快照保存至「我的歌单」"
          >
            <Download className="h-3.5 w-3.5" />
            <span>保存至我的歌单</span>
          </button>
        )}
      </div>

      {/* 歌单概览头图 */}
      <div className="holo-card relative overflow-hidden rounded-2xl p-4 sm:p-6">
        <div className="absolute inset-0 bg-gradient-to-br from-[var(--holo-surface)] via-white/80 to-[#f6f3fc]" />
        {cover && (
          <div
            className="absolute inset-0 scale-110 bg-cover bg-center opacity-15 blur-2xl"
            style={{ backgroundImage: `url(${cover})` }}
          />
        )}
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
          {/* 歌单封面 */}
          <div className="relative h-32 w-32 shrink-0 overflow-hidden rounded-2xl bg-[var(--holo-surface-hover)] shadow-md sm:h-40 sm:w-40">
            {cover && <HoloImage src={cover} alt={name} sizes="160px" priority />}
          </div>

          {/* 歌单元信息 */}
          <div className="min-w-0 flex-1 space-y-2.5">
            <h1 className="text-lg font-black tracking-tight text-[var(--holo-text-strong)] sm:text-xl">{name}</h1>

            {/* 创建者与播放量 */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--holo-text-subtle)]">
              {creator?.nickname && (
                <div className="flex items-center gap-1.5">
                  {creator.avatar && (
                    <div className="relative h-5 w-5 shrink-0 overflow-hidden rounded-full bg-[var(--holo-surface-hover)]">
                      <HoloImage src={creator.avatar} alt="" sizes="20px" />
                    </div>
                  )}
                  <span className="font-medium text-[var(--holo-text-strong)]">{creator.nickname}</span>
                </div>
              )}
              <span>·</span>
              <span>{formatCount(playCount)} 次收听</span>
              <span>·</span>
              <span>共 {tracks.length || initialInfo?.trackCount || 0} 首歌曲</span>
            </div>

            {/* 分类标签 */}
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-[var(--holo-surface-hover)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--holo-text-muted)]"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}

            {/* 描述 */}
            {description && (
              <p className="line-clamp-2 text-xs leading-relaxed text-[var(--holo-text-subtle)]">
                {description}
              </p>
            )}

            {/* 操作按钮 */}
            <div className="pt-1 flex items-center gap-2">
              <button
                onClick={() => tracks.length > 0 && onPlayAll(tracks)}
                disabled={loading || tracks.length === 0}
                className="holo-button flex items-center gap-1.5 rounded-full bg-[var(--holo-fill)] px-4 py-2 text-xs font-bold text-white shadow-[0_4px_16px_rgba(215,36,54,0.3)] transition hover:brightness-105 disabled:opacity-50"
              >
                <PlayCircle className="h-4 w-4 fill-white text-[var(--holo-red)]" />
                <span>播放全部 ({tracks.length})</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 歌曲列表 */}
      {loading ? (
        <div className="holo-card flex min-h-[220px] items-center justify-center rounded-2xl text-xs text-[var(--holo-text-subtle)]">
          正在加载歌曲列表…
        </div>
      ) : error ? (
        <div role="alert" className="holo-card flex flex-col items-center gap-2 rounded-2xl p-6 text-center">
          <p className="text-xs text-rose-500">{error}</p>
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className="holo-button inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--holo-border)] bg-[var(--holo-surface)] px-4 text-xs font-semibold text-[var(--holo-text-muted)] transition hover:border-[var(--holo-red)]/40 hover:text-[var(--holo-text-strong)]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </button>
        </div>
      ) : (
        <TrackList
          tracks={tracks}
          currentKey={currentKey}
          isPlaying={isPlaying}
          favKeys={favKeys}
          onPlay={onPlayTrack}
          onToggleFav={onToggleFav}
          onAddQueue={() => {}}
        />
      )}
    </div>
  );
}
