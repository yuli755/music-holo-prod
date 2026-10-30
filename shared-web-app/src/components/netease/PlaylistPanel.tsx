"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Download, ListMusic, Play, Plus, Trash2, X } from "lucide-react";
import type { RawPlatformTrack } from "@/types/music";
import { secureImageUrl } from "@/lib/platforms";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { EmptyState } from "@/components/ui";
import HoloImage from "./HoloImage";

interface PlaylistSummary {
  id: number;
  name: string;
  description: string | null;
  trackCount: number;
  cover: string | null;
}

interface PlaylistPanelProps {
  onOpenPlaylist: (id: number) => void;
  onRefresh: () => void;
}

const api = "/api/user";

/** 我的歌单：创建 + 列表（网易云侧栏式） */
export function PlaylistListPanel({ onOpenPlaylist, onRefresh }: PlaylistPanelProps) {
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importValue, setImportValue] = useState("");
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);

  /**
   * 加载歌单列表。setState 全部放进 .then 回调（与 CommentsPanel 同一范式）：
   * effect 同步段只发起请求，不与 React 状态交互（react-hooks/set-state-in-effect）。
   */
  const load = useCallback(() => {
    return fetch(`${api}?type=playlists`)
      .then((res) => res.json())
      .then((json) => {
        if (json.success) setPlaylists(json.data ?? []);
      })
      .catch(() => {
        /* silent */
      });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    const n = name.trim();
    if (!n) return;
    await fetch(api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_playlist", name: n, description: "Music Holo 歌单" }),
    });
    setName("");
    setCreating(false);
    await load();
    onRefresh();
  };

  const remove = async (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    if (!confirm("确认删除该歌单及其所有曲目？")) return;
    await fetch(api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_playlist", playlistId: id }),
    });
    await load();
    onRefresh();
  };

  /** 网易云歌单 ID / 分享链接一键导入（曲目快照） */
  const importPlaylist = async () => {
    const v = importValue.trim();
    if (!v || importing) return;
    setImporting(true);
    setImportMsg(null);
    try {
      const res = await fetch("/api/music/playlist-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: v }),
      });
      const json = await res.json();
      if (!json.success) {
        if (res.status === 401 || json.code === "AUTH_REQUIRED") {
          throw new Error("导入歌单需先登录，请点击右上角头像登录后再试");
        }
        throw new Error(json.error || "导入失败");
      }
      setImportMsg({ ok: true, text: `已导入「${json.data.name}」${json.data.imported} 首` });
      setImportValue("");
      await load();
      onRefresh();
    } catch (e) {
      setImportMsg({ ok: false, text: e instanceof Error ? e.message : "导入失败" });
    } finally {
      setImporting(false);
    }
  };

  return (
    <CollapsibleSection
      title="我的歌单"
      icon={<ListMusic className="h-4 w-4 text-[var(--holo-red)]" />}
      badge={<span className="text-[10px] text-[#a3a6b6]">{playlists.length}</span>}
    >
      {creating ? (
        <div className="flex gap-1.5">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
              if (e.key === "Escape") setCreating(false);
            }}
            placeholder="歌单名称"
            className="h-8 min-w-0 flex-1 rounded-lg border border-[#e2e4ee] bg-white px-2 text-[12px] outline-none focus:border-[var(--holo-red)]"
          />
          <button
            onClick={() => void create()}
            className="rounded-lg bg-[var(--holo-red)] px-2.5 text-[11px] font-semibold text-white"
          >
            创建
          </button>
        </div>
      ) : (
        <button
          onClick={() => setCreating(true)}
          className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#d9dbe6] py-2 text-[11px] font-medium text-[#8b8ea1] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
        >
          <Plus className="h-3.5 w-3.5" />
          创建歌单
        </button>
      )}

      <button
        onClick={() => setImportOpen((v) => !v)}
        className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#d9dbe6] py-2 text-[11px] font-medium text-[#8b8ea1] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
      >
        <Download className="h-3.5 w-3.5" />
        导入网易云歌单
      </button>
      {importOpen && (
        <div className="mb-2 rounded-lg border border-[#eceef5] bg-[#fafbfe] p-2">
          <div className="flex gap-1.5">
            <input
              autoFocus
              value={importValue}
              onChange={(e) => setImportValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void importPlaylist();
                if (e.key === "Escape") setImportOpen(false);
              }}
              placeholder="歌单 ID 或分享链接"
              className="h-8 min-w-0 flex-1 rounded-lg border border-[#e2e4ee] bg-white px-2 text-[12px] outline-none focus:border-[var(--holo-red)]"
            />
            <button
              onClick={() => void importPlaylist()}
              disabled={importing || !importValue.trim()}
              className="rounded-lg bg-[var(--holo-red)] px-2.5 text-[11px] font-semibold text-white disabled:opacity-40"
            >
              {importing ? "导入中…" : "导入"}
            </button>
          </div>
          {importMsg && (
            <p className={`mt-1.5 text-[10px] ${importMsg.ok ? "text-emerald-600" : "text-rose-500"}`}>
              {importMsg.text}
            </p>
          )}
        </div>
      )}

      {playlists.length === 0 ? (
        <p className="py-3 text-center text-[11px] text-[#b0b3c0]">还没有歌单，点击上方创建</p>
      ) : (
        <ul className="space-y-0.5">
          {playlists.map((pl) => (
            <li key={pl.id}>
              <div
                onClick={() => onOpenPlaylist(pl.id)}
                className="group flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition hover:bg-[#f6f7fb]"
              >
                <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-[#3d4160] to-[#7b67ad] shadow-sm">
                  {pl.cover ? (
                    <HoloImage src={pl.cover} alt={pl.name} sizes="36px" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-white/70">
                      <ListMusic className="h-4 w-4" />
                    </span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium text-[#3d4053]">{pl.name}</span>
                  <span className="block text-[10px] text-[#a9acbb]">{pl.trackCount} 首</span>
                </span>
                <button
                  onClick={(e) => void remove(e, pl.id)}
                  className="rounded-full p-1 text-[#c3c6d4] opacity-0 transition hover:bg-rose-50 hover:text-rose-500 group-hover:opacity-100"
                  title="删除歌单"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </CollapsibleSection>
  );
}

interface PlaylistDetailProps {
  playlistId: number;
  onBack: () => void;
  onPlay: (t: RawPlatformTrack, list: RawPlatformTrack[]) => void;
  onAddToQueue: (t: RawPlatformTrack) => void;
}

/** 歌单详情页（参考网易云歌单详情：封面 + 标题 + 曲目列表） */
export function PlaylistDetail({ playlistId, onBack, onPlay, onAddToQueue }: PlaylistDetailProps) {
  const [data, setData] = useState<{
    name: string;
    description: string | null;
    tracks: RawPlatformTrack[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`${api}?type=playlistDetail&playlistId=${playlistId}`);
        const json = await res.json();
        if (!cancelled && json.success) setData(json.data);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [playlistId]);

  const removeTrack = async (trackId: string) => {
    await fetch(api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove_from_playlist", playlistId, trackId }),
    });
    setData((d) => (d ? { ...d, tracks: d.tracks.filter((t) => t.id !== trackId) } : d));
  };

  if (loading) {
    return (
      <div className="holo-card flex min-h-[200px] items-center justify-center rounded-2xl text-[#a9acbb]">
        正在加载歌单…
      </div>
    );
  }
  if (!data) return <EmptyState icon={ListMusic} title="歌单不存在或已删除" className="holo-card rounded-2xl" />;

  const tracks = data.tracks ?? [];
  const cover = tracks[0]?.picUrl || tracks[0]?.album?.picUrl;
  const totalDuration = tracks.reduce((sum, t) => sum + (Number(t.duration) || 0), 0);

  return (
    <div className="space-y-4">
      {/* 歌单头部（与歌手主页统一的设计语言） */}
      <div className="holo-card relative overflow-hidden rounded-2xl">
        <div className="absolute inset-0 bg-gradient-to-br from-white/92 via-white/78 to-[#f3f2fb]" />
        <div
          className="absolute inset-0 scale-110 bg-cover bg-center opacity-20 blur-2xl"
          style={cover ? { backgroundImage: `url(${secureImageUrl(cover)})` } : undefined}
        />
        <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full border border-[var(--holo-cyan)]/20 bg-[var(--holo-cyan)]/5" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-40 w-40 rounded-full bg-[var(--holo-glow)]/5 blur-2xl" />

        <div className="relative flex gap-4 p-4 sm:gap-5 sm:p-6">
          <span className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-[#3d4160] to-[#7b67ad] shadow-[0_14px_28px_rgba(25,28,55,.2)] ring-4 ring-white sm:h-32 sm:w-32">
            {cover ? (
              <HoloImage src={cover} alt={data.name} sizes="128px" />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-white/70">
                <ListMusic className="h-10 w-10" />
              </span>
            )}
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="rounded-full bg-[var(--holo-red)] px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm">
                  歌单
                </span>
                <h2 className="mt-1.5 truncate text-xl font-bold tracking-tight text-[#26283a] sm:text-2xl">
                  {data.name}
                </h2>
              </div>
              <button
                onClick={onBack}
                className="flex shrink-0 items-center gap-1 rounded-full border border-[#dfe1eb] bg-white/70 px-3 py-1.5 text-[11px] text-[#6b6f83] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
              >
                <ArrowLeft className="h-3 w-3" />
                返回
              </button>
            </div>

            <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[#7a7e92]">
              {data.description || "暂无简介"}
            </p>

            {/* 统计行 */}
            <div className="mt-2.5 flex flex-wrap gap-3 text-[11px] text-[#6b6f83]">
              <span>曲目 {tracks.length}</span>
              {totalDuration > 0 && (
                <span>
                  总时长 {Math.floor(totalDuration / 60)} 分 {totalDuration % 60} 秒
                </span>
              )}
              <span className="text-[#a9acbb]">
                {tracks.length > 0
                  ? `来源 ${Array.from(new Set(tracks.map((t) => t.platformId))).join(" / ")}`
                  : "尚未添加曲目"}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                onClick={() => tracks.length > 0 && onPlay(tracks[0], tracks)}
                disabled={tracks.length === 0}
                className="holo-button flex items-center gap-1.5 rounded-full bg-[var(--holo-red)] px-4 py-2 text-[11px] font-semibold text-white shadow-[0_6px_16px_color-mix(in_srgb,var(--holo-red)_26%,transparent)] transition hover:brightness-110 disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                播放全部
              </button>
              <button
                onClick={() => tracks.forEach(onAddToQueue)}
                disabled={tracks.length === 0}
                className="flex items-center gap-1.5 rounded-full border border-[#dfe1eb] bg-white/70 px-3.5 py-2 text-[11px] text-[#6b6f83] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)] disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                加入队列
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 曲目列表 */}
      {tracks.length === 0 ? (
        <EmptyState
          icon={ListMusic}
          title="歌单还是空的"
          hint="在曲目列表中点击「+」加入歌单"
          className="holo-card rounded-2xl"
        />
      ) : (
        <ul className="holo-card divide-y divide-[#f0f1f5] overflow-hidden rounded-2xl">
          {tracks.map((t, i) => (
            <li key={`${t.platformId}-${t.id}-${i}`} className="group flex items-center gap-3 px-4 py-2.5 hover:bg-[#f8f9fc]">
              <span className="w-5 shrink-0 text-center font-mono text-[11px] text-[#b0b3c2]">{i + 1}</span>
              <button
                onClick={() => onPlay(t, tracks)}
                className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg"
                aria-label={`播放 ${t.name}`}
              >
                <HoloImage src={t.picUrl || t.album?.picUrl} alt={t.name} sizes="40px" />
                <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                  <Play className="h-4 w-4 translate-x-px fill-white text-white" />
                </span>
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-[#33354a]">{t.name}</p>
                <p className="truncate text-[10px] text-[#9a9dad]">{t.artists.map((a) => a.name).join(" / ")}</p>
              </div>
              <button
                onClick={() => onAddToQueue(t)}
                className="rounded-full p-1.5 text-[#8d91a2] transition hover:bg-[#f0f1f7] hover:text-[var(--holo-red)] active:scale-90"
                title="加入播放队列"
                aria-label={`加入队列：${t.name}`}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => void removeTrack(t.id)}
                className="rounded-full p-1.5 text-[#a3a7b8] transition hover:bg-rose-50 hover:text-rose-500 active:scale-90"
                title="从歌单移除"
                aria-label={`移除：${t.name}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
