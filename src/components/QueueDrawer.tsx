"use client";

import React from "react";
import { ListMusic, Play, Trash2, X, ListFilter } from "lucide-react";
import { RawPlatformTrack } from "@/types/music";
import { formatTime } from "@/lib/lrcParser";
import { PLATFORM_MAP, trackKey } from "@/lib/platforms";

interface QueueDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  queue: RawPlatformTrack[];
  currentKey?: string;
  isPlaying: boolean;
  onPlay: (index: number) => void;
  onRemove: (index: number) => void;
  onClear: () => void;
  /** 一键去重：移除同一 (平台, 原生 ID) 的重复曲目 */
  onDedupe: () => void;
  /** 拖拽排序回调（P1） */
  onReorder: (from: number, to: number) => void;
}

export default function QueueDrawer({
  isOpen,
  onClose,
  queue,
  currentKey,
  isPlaying,
  onPlay,
  onRemove,
  onClear,
  onDedupe,
  onReorder,
}: QueueDrawerProps) {
  const dragFrom = React.useRef<number | null>(null);
  const [dragOver, setDragOver] = React.useState<number | null>(null);

  if (!isOpen) return null;

  const handleDrop = (to: number) => {
    const from = dragFrom.current;
    dragFrom.current = null;
    setDragOver(null);
    if (from !== null && from !== to) onReorder(from, to);
  };

  return (
    <>
      <div className="fixed inset-0 z-[45]" onClick={onClose} />
      <div data-testid="queue-drawer" className="animate-slide-up fixed bottom-[calc(var(--holo-mobile-nav-h)+4.25rem+0.5rem)] right-3 z-50 flex max-h-[55vh] w-[min(380px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl bg-[var(--holo-surface)]/95 text-[var(--holo-text-strong)] shadow-2xl ring-1 ring-[var(--holo-border)] backdrop-blur-xl sm:bottom-20 sm:right-6 sm:max-h-[60vh]">
        <div className="flex items-center justify-between border-b border-[var(--holo-border)] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ListMusic className="h-4 w-4 text-[var(--holo-red)]" />
            播放列表 <span className="text-xs font-normal text-[var(--holo-text-subtle)]">({queue.length})</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={onDedupe}
              data-testid="queue-dedupe"
              title="移除重复曲目（同一平台同一首歌只留一首）"
              className="flex min-h-9 items-center gap-1 rounded px-3 py-1 text-xs text-[var(--holo-text-subtle)] hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-red)] active:scale-95"
            >
              <ListFilter className="h-3.5 w-3.5" />
              去重
            </button>
            <button
              onClick={onClear}
              data-testid="queue-clear"
              className="flex min-h-9 items-center gap-1 rounded px-3 py-1 text-xs text-[var(--holo-text-subtle)] hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-red)] active:scale-95"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空
            </button>
            <button onClick={onClose} data-testid="queue-close" className="rounded p-2 text-[var(--holo-text-subtle)] hover:bg-[var(--holo-surface-hover)] active:scale-95" aria-label="关闭播放列表">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="no-scrollbar flex-1 overflow-y-auto">
          {queue.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--holo-text-subtle)]">播放列表为空，点击曲目即可加入</div>
          ) : (
            queue.map((t, i) => {
              const active = trackKey(t.platformId, t.id) === currentKey;
              return (
                <div
                  key={`${t.platformId}-${t.id}-${i}`}
                  data-testid={`queue-row-${i}`}
                  onClick={() => onPlay(i)}
                  draggable
                  onDragStart={() => {
                    dragFrom.current = i;
                  }}
                  onDragEnd={() => {
                    dragFrom.current = null;
                    setDragOver(null);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(i);
                  }}
                  onDragLeave={() => setDragOver((v) => (v === i ? null : v))}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDrop(i);
                  }}
                  className={`group flex min-h-14 cursor-pointer cursor-grab items-center gap-3 border-b border-[var(--holo-border)] px-4 py-2.5 text-sm active:cursor-grabbing ${
                    dragOver === i ? "bg-[var(--holo-surface-active)] ring-1 ring-inset ring-[#c20c0c]/30" : active ? "bg-[var(--holo-surface-active)]" : "hover:bg-[var(--holo-surface-sunken)]"
                  }`}
                >
                  <span className={`w-5 shrink-0 cursor-grab text-center text-xs ${active ? "text-[var(--holo-red)]" : "text-[var(--holo-text-subtle)]"}`} title="拖拽排序">
                    {active && isPlaying ? "▶" : i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className={`truncate ${active ? "font-medium text-[var(--holo-red)]" : ""}`}>{t.name}</div>
                    <div className="truncate text-xs text-[var(--holo-text-subtle)]">
                      {t.artists.map((a) => a.name).join(" / ")} · {PLATFORM_MAP[t.platformId]?.short}
                    </div>
                  </div>
                  <span className="font-mono text-xs text-[var(--holo-text-subtle)]">{formatTime(t.duration || 0)}</span>
                  <div className="flex opacity-0 group-hover:opacity-100">
                    <button onClick={(e) => { e.stopPropagation(); onPlay(i); }} className="rounded-full p-2 text-[var(--holo-red)] hover:bg-[var(--holo-surface-active)]">
                      <Play className="h-3.5 w-3.5 fill-current" />
                    </button>
                    <button onClick={(e) => { e.stopPropagation(); onRemove(i); }} className="rounded-full p-2 text-[var(--holo-text-subtle)] hover:text-[var(--holo-red)]">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </>
  );
}
