"use client";

import React, { useState } from "react";
import { Play, X, Disc3, Library } from "lucide-react";
import { secureImageUrl } from "@/lib/platforms";
import HoloImage from "./HoloImage";

export interface ArtistAlbumView {
  id: string;
  name: string;
  cover?: string;
  size?: number;
  publishTime?: number;
}

export interface ArtistView {
  id: string;
  name: string;
  avatar?: string;
  briefDesc?: string;
  musicSize?: number;
  albumSize?: number;
  hotSongs: unknown[];
  albums?: ArtistAlbumView[];
}

interface ArtistHeaderProps {
  artist: ArtistView;
  onPlayAll: () => void;
  onClose: () => void;
  /** 当前打开的专辑 id（null = 热门歌曲页签） */
  activeAlbumId: string | null;
  onSelectAlbum: (albumId: string | null) => void;
}

/** 专辑封面网格：歌手页「专辑」页签内容 */
function AlbumGrid({ albums, onSelect }: { albums: ArtistAlbumView[]; onSelect: (id: string) => void }) {
  return (
    <div className="holo-card overflow-hidden rounded-2xl p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2 border-b border-[var(--holo-border)] pb-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-100 text-rose-600">
          <Library className="h-4 w-4" />
        </span>
        <h3 className="text-sm font-bold text-[var(--holo-text-strong)]">专辑 · {albums.length} 张</h3>
        <span className="ml-auto text-[11px] text-[var(--holo-text-subtle)]">点击查看专辑曲目</span>
      </div>
      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
        {albums.map((a) => (
          <button
            key={a.id}
            onClick={() => onSelect(a.id)}
            className="group text-left"
            aria-label={`打开专辑 ${a.name}`}
          >
            <div className="relative aspect-square overflow-hidden rounded-xl bg-gradient-to-br from-[#e8eaf2] to-[#d5d8e6] shadow-sm transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lg">
              {a.cover ? (
                <HoloImage src={a.cover} alt={a.name} sizes="(max-width: 768px) 28vw, 150px" className="transition duration-500 group-hover:scale-110" />
              ) : (
                <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#3d4160] to-[#7b67ad] text-white/80">
                  <Disc3 className="h-7 w-7" />
                </span>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
              <span className="absolute bottom-1.5 right-1.5 flex h-7 w-7 translate-y-1 items-center justify-center rounded-full bg-[var(--holo-fill)] text-white opacity-0 shadow-lg transition duration-300 group-hover:translate-y-0 group-hover:opacity-100">
                <Play className="h-3 w-3 fill-current" />
              </span>
            </div>
            <p className="mt-1.5 truncate text-[11px] font-semibold text-[var(--holo-text-strong)] transition group-hover:text-[var(--holo-red)]">{a.name}</p>
            <p className="truncate text-[10px] text-[var(--holo-text-subtle)]">
              {a.publishTime ? new Date(a.publishTime).getFullYear() + " · " : ""}
              {a.size ? `${a.size} 首` : "专辑"}
            </p>
          </button>
        ))}
      </div>
    </div>
  );
}

/** 网易云式歌手主页头部：头像 + 名称 + 单曲/专辑数 + 简介 + 热门歌曲/专辑页签 */
export default function ArtistHeader({ artist, onPlayAll, onClose, activeAlbumId, onSelectAlbum }: ArtistHeaderProps) {
  const [expanded, setExpanded] = useState(false);
  const hasAlbums = !!artist.albums?.length;
  return (
    <div className="space-y-4">
      <div className="holo-card relative overflow-hidden rounded-2xl">
        <div className="absolute inset-0 bg-gradient-to-br from-[var(--holo-surface)]/92 via-white/78 to-[#f3f2fb]" />
        <div
          className="absolute inset-0 scale-110 bg-cover bg-center opacity-20 blur-2xl"
          style={artist.avatar ? { backgroundImage: `url(${secureImageUrl(artist.avatar)})` } : undefined}
        />
        <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full border border-[var(--holo-cyan)]/20 bg-[var(--holo-cyan)]/5" />
        <div className="relative flex gap-4 p-4 sm:gap-5 sm:p-6">
          {artist.avatar ? (
            <span className="relative block h-24 w-24 shrink-0 overflow-hidden rounded-2xl shadow-[0_14px_28px_rgba(25,28,55,.2)] ring-4 ring-white sm:h-32 sm:w-32">
              <HoloImage src={artist.avatar} alt={artist.name} sizes="(max-width: 640px) 96px, 128px" priority />
            </span>
          ) : (
            <span className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#23263f] to-[#7b67ad] text-white/70 shadow-lg sm:h-32 sm:w-32">
              <Disc3 className="h-10 w-10" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="rounded-full bg-[var(--holo-fill)] px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm">歌手</span>
                <h2 className="mt-1.5 text-2xl font-bold text-[var(--holo-text-strong)]">{artist.name}</h2>
              </div>
              <button
                onClick={onClose}
                className="rounded-full p-1.5 text-[var(--holo-text-subtle)] hover:bg-black/5 hover:text-[var(--holo-text-strong)]"
                title="返回"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 flex gap-4 text-xs text-[var(--holo-text-muted)]">
              {typeof artist.musicSize === "number" && <span>单曲 {artist.musicSize}</span>}
              {typeof artist.albumSize === "number" && <span>专辑 {artist.albumSize}</span>}
              <span>热门 {artist.hotSongs.length} 首</span>
            </div>
            {artist.briefDesc && (
              <p
                onClick={() => setExpanded((v) => !v)}
                className={`mt-2 cursor-pointer text-xs leading-relaxed text-[var(--holo-text-muted)] ${expanded ? "" : "line-clamp-2"}`}
                title={expanded ? "收起" : "展开简介"}
              >
                {artist.briefDesc}
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {/* 页签：热门歌曲 / 专辑（对标网易云歌手主页页签结构） */}
              <div className="flex items-center rounded-full border border-[var(--holo-border)] bg-[var(--holo-surface)]/85 p-0.5">
                <button
                  onClick={() => onSelectAlbum(null)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    activeAlbumId === null ? "bg-[var(--holo-fill)] text-white shadow-sm" : "text-[var(--holo-text-muted)] hover:text-[var(--holo-text-strong)]"
                  }`}
                >
                  热门歌曲
                </button>
                {hasAlbums && (
                  <button
                    onClick={() => onSelectAlbum(artist.albums![0].id)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      activeAlbumId !== null ? "bg-[var(--holo-fill)] text-white shadow-sm" : "text-[var(--holo-text-muted)] hover:text-[var(--holo-text-strong)]"
                    }`}
                  >
                    专辑 {artist.albums!.length}
                  </button>
                )}
              </div>
              {activeAlbumId === null && (
                <button
                  onClick={onPlayAll}
                  disabled={artist.hotSongs.length === 0}
                  className="holo-button holo-primary-button flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  播放热门 {artist.hotSongs.length} 首
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {activeAlbumId !== null && hasAlbums && (
        <AlbumGrid albums={artist.albums!} onSelect={onSelectAlbum} />
      )}
    </div>
  );
}
