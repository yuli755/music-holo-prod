"use client";

/**
 * 歌词详细页专用的播放列表浮窗
 * ------------------------------------------------------------------
 * 为什么单独做一个，而不复用全局的 QueueDrawer：
 *  1. 歌词页是全屏沉浸层（z-60 + 不透明底色），全局浮窗的 z-50 会被压在下面，肉眼直接不可见；
 *  2. 复用全局那一个实例会带来两套开合状态互相打架的问题。
 * 因此这里复用同一份队列数据与回调，只把「层级 + 位置」换成沉浸页内的版本：
 * 尺寸、圆角、拖拽排序、悬停操作按钮等一律与 QueueDrawer 对齐，用户不必重建肌肉记忆。
 */

import React from "react";
import { ListMusic, Play, Trash2, X } from "lucide-react";
import { RawPlatformTrack } from "@/types/music";
import { formatTime } from "@/lib/lrcParser";
import { PLATFORM_MAP, trackKey } from "@/lib/platforms";

interface StageQueueSheetProps {
  isOpen: boolean;
  onClose: () => void;
  queue: RawPlatformTrack[];
  currentKey?: string;
  isPlaying: boolean;
  /** 点某一首直接播（不自动关闭，方便连续挑歌） */
  onPlay: (index: number) => void;
  onRemove: (index: number) => void;
  onClear: () => void;
  /** 拖拽排序回调（与全局播放列表同一套语义） */
  onReorder: (from: number, to: number) => void;
}

export default function StageQueueSheet({
  isOpen,
  onClose,
  queue,
  currentKey,
  isPlaying,
  onPlay,
  onRemove,
  onClear,
  onReorder,
}: StageQueueSheetProps) {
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
      {/* 点空白关闭 */}
      <div className="fixed inset-0 z-[65]" onClick={onClose} />
      <div className="animate-slide-up fixed bottom-[calc(var(--holo-mobile-nav-h)+4.25rem+0.5rem)] right-3 z-[70] flex max-h-[55vh] w-[min(380px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#12131f]/95 text-white shadow-2xl backdrop-blur-xl sm:bottom-20 sm:right-6 sm:max-h-[60vh]">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ListMusic className="h-4 w-4 text-[var(--holo-red)]" />
            播放列表 <span className="text-xs font-normal text-white/45">({queue.length})</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={onClear}
              className="flex items-center gap-1 rounded px-2 py-1 text-xs text-white/50 transition hover:bg-white/10 hover:text-[var(--holo-red)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空
            </button>
            <button
              onClick={onClose}
              className="rounded p-1 text-white/50 transition hover:bg-white/10 hover:text-white"
              title="关闭"
              aria-label="关闭播放列表"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="no-scrollbar flex-1 overflow-y-auto">
          {queue.length === 0 ? (
            <div className="py-12 text-center text-xs text-white/45">播放列表为空，点击曲目即可加入</div>
          ) : (
            queue.map((t, i) => {
              const active = trackKey(t.platformId, t.id) === currentKey;
              return (
                <div
                  key={`${t.platformId}-${t.id}-${i}`}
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
                  className={`group flex min-h-14 cursor-pointer cursor-grab items-center gap-3 border-b border-white/5 px-4 py-2.5 text-sm active:cursor-grabbing ${
                    dragOver === i
                      ? "bg-white/10 ring-1 ring-inset ring-[var(--holo-red)]/30"
                      : active
                        ? "bg-white/[0.07]"
                        : "hover:bg-white/[0.04]"
                  }`}
                >
                  <span
                    className={`w-5 shrink-0 cursor-grab text-center text-xs ${active ? "text-[var(--holo-red)]" : "text-white/35"}`}
                    title="拖拽排序"
                  >
                    {active && isPlaying ? "▶" : i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className={`truncate ${active ? "font-medium text-[var(--holo-red)]" : "text-white/90"}`}>
                      {t.name}
                    </div>
                    <div className="truncate text-xs text-white/45">
                      {t.artists.map((a) => a.name).join(" / ")} · {PLATFORM_MAP[t.platformId]?.short}
                    </div>
                  </div>
                  <span className="font-mono text-xs text-white/40">{formatTime(t.duration || 0)}</span>
                  <div className="flex opacity-0 transition group-hover:opacity-100">
                    <button
                      onClick={(e) => { e.stopPropagation(); onPlay(i); }}
                      className="rounded-full p-2 text-[var(--holo-red)] hover:bg-white/10"
                      title="播放这首"
                      aria-label={`播放 ${t.name}`}
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); onRemove(i); }}
                      className="rounded-full p-1 text-white/45 transition hover:bg-white/10 hover:text-[var(--holo-red)]"
                      title="从列表移除"
                      aria-label={`从播放列表移除 ${t.name}`}
                    >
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
