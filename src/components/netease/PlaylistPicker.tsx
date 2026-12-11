"use client";

import React, { useEffect, useState } from "react";
import { FolderPlus, ListMusic, Plus, X } from "lucide-react";
import type { RawPlatformTrack } from "@/types/music";
import { libraryService } from "@/lib/services";
import { ERROR_CODE } from "@/lib/errors";

export default function PlaylistPicker({ tracks, onClose, onDone, onAuthRequired }: {
  /** 支持单首与多选批量：多选模式传入选中曲目数组 */
  tracks: RawPlatformTrack[];
  onClose: () => void;
  onDone: (msg: string) => void;
  onAuthRequired?: () => void;
}) {
  const [list, setList] = useState<Array<{ id: number; name: string; trackCount: number }>>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!tracks.length) return;
    let cancelled = false;
    void libraryService.playlists().then(result => {
      if (cancelled) return;
      setList(result.ok ? result.data : []);
      setError(result.ok ? "" : result.error?.detail || "歌单加载失败，请重试");
      setNeedsLogin(result.error?.code === ERROR_CODE.AUTH_REQUIRED);
    });
    return () => { cancelled = true; };
  }, [tracks]);
  if (!tracks.length) return null;

  /** 批量加入：逐首加入并汇总结果（与单首语义一致，已存在的歌曲不计入新增） */
  const add = async (playlistId: number) => {
    let added = 0, skipped = 0;
    for (const track of tracks) {
      const result = await libraryService.addToPlaylist(playlistId, track);
      if (!result.ok) {
        setError(result.error?.detail || "加入歌单失败，请重试");
        setNeedsLogin(result.error?.code === ERROR_CODE.AUTH_REQUIRED);
        return;
      }
      if (result.data.added) added += 1; else skipped += 1;
    }
    const parts = [added > 0 ? `已加入 ${added} 首` : ""]
      .filter(Boolean)
      .concat(skipped > 0 ? `${skipped} 首已在歌单中` : []);
    onDone(parts.join("，") || "歌曲已在歌单中");
    onClose();
  };
  const submit = async (playlistId?: number) => {
    if (busy || (playlistId == null && !name.trim())) return;
    setBusy(true); setError(""); setNeedsLogin(false);
    try {
      if (playlistId != null) { await add(playlistId); return; }
      const result = await libraryService.createPlaylist(name.trim());
      if (!result.ok || !result.data?.id) {
        setError(result.error?.detail || "创建歌单失败，请重试");
        setNeedsLogin(result.error?.code === ERROR_CODE.AUTH_REQUIRED);
        return;
      }
      setList(previous => [{ ...result.data, trackCount: 0 }, ...previous]);
      setName("");
      await add(result.data.id);
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[72] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm" onClick={e => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="加入歌单" className="w-full max-w-sm overflow-hidden rounded-2xl bg-[var(--holo-surface)] shadow-2xl">
        <div className="flex items-center border-b border-[var(--holo-border)] px-4 py-3">
          <FolderPlus className="mr-2 h-4 w-4 text-[var(--holo-red)]" /><b className="flex-1 text-sm">加入歌单</b>
          <button aria-label="关闭加入歌单" onClick={onClose} className="flex h-10 w-10 items-center justify-center"><X className="h-4 w-4 text-[var(--holo-text-subtle)]" /></button>
        </div>
        {error && <div role="alert" className="px-4 py-3 text-xs text-rose-600">{error}{needsLogin && onAuthRequired && <button onClick={onAuthRequired} className="ml-2 underline">登录账号</button>}</div>}
        <div className="max-h-72 overflow-y-auto p-2">
          {list.map(playlist => <button key={playlist.id} disabled={busy} onClick={() => void submit(playlist.id)} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-[var(--holo-surface-hover)] disabled:opacity-50">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-[#3d4160] to-[#7b67ad] text-white"><ListMusic className="h-4 w-4" /></span>
            <span className="flex-1 truncate text-xs font-medium">{playlist.name}</span><span className="text-[10px] text-[var(--holo-text-subtle)]">{playlist.trackCount} 首</span>
          </button>)}
        </div>
        <div className="flex gap-2 border-t border-[var(--holo-border)] p-3">
          <input value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === "Enter" && void submit()} placeholder="新建歌单名称" className="h-9 min-w-0 flex-1 rounded-lg border border-[var(--holo-border)] px-3 text-xs" />
          <button disabled={busy || !name.trim()} onClick={() => void submit()} className="flex items-center gap-1 rounded-lg bg-[var(--holo-fill)] px-3 text-xs font-semibold text-white disabled:opacity-50"><Plus className="h-4 w-4" />{busy ? "保存中…" : "创建并加入"}</button>
        </div>
      </div>
    </div>
  );
}
