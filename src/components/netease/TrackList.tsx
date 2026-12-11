"use client";

import React from "react";
import { AlertTriangle, CheckSquare, Disc3, FolderPlus, Heart, ListPlus, Loader2, MoreHorizontal, Play, Radio, Repeat, Trash2 } from "lucide-react";
import type { RawPlatformTrack } from "@/types/music";
import { formatTime } from "@/lib/lrcParser";
import { getPlatform, trackKey } from "@/lib/platforms";
import { HISTORY_TEXT } from "@/lib/constants";
import TrackCover from "./TrackCover";
import SwipeRow from "@/components/ui/SwipeRow";

interface TrackListProps {
  tracks: RawPlatformTrack[];
  currentKey?: string;
  isPlaying: boolean;
  favKeys: Set<string>;
  failedKeys?: Set<string>;
  isLoading?: boolean;
  emptyText?: string;
  showRank?: boolean;
  /** 展示每条曲目的合并播放次数（播放历史视图使用） */
  showPlayCount?: boolean;
  onPlay: (track: RawPlatformTrack, index: number) => void;
  onToggleFav: (track: RawPlatformTrack) => void;
  onAddQueue: (track: RawPlatformTrack) => void;
  onAddPlaylist?: (track: RawPlatformTrack) => void;
  onArtistClick?: (name: string) => void;
  /**
   * 每行「更多」：打开统一歌曲操作面板（收藏/分享/音质音源），对标网易云与 QQ 列表行的 ⋮ 入口。
   * 失败曲目的诊断入口也收在这个面板第一行：行内 14px 三角的热区不到 26px，
   * 手指点不中；面板行则是 44px，见 TrackActionSheet 的 failure 行。
   */
  onMore?: (track: RawPlatformTrack) => void;

  /* ---------- 多选编辑（G8） ---------- */
  /** 是否允许进入多选模式（由父级在合适的视图开启） */
  multiSelectEnabled?: boolean;
  /** 当前已选中的曲目键集合 */
  selectedKeys?: Set<string>;
  /** 切换某首的选中态 */
  onToggleSelect?: (track: RawPlatformTrack) => void;
  /** 退出多选模式 */
  onExitMultiSelect?: () => void;
  /** 全选 / 取消全选 */
  onToggleSelectAll?: (selectAll: boolean) => void;
  /** 批量加入歌单（打开歌单选择器） */
  onBatchAddPlaylist?: (tracks: RawPlatformTrack[]) => void;
  /** 批量加入队列 */
  onBatchAddQueue?: (tracks: RawPlatformTrack[]) => void;
  /** 批量删除（收藏/历史列表移除；目录类列表由父级决定语义） */
  onBatchDelete?: (tracks: RawPlatformTrack[]) => void;
}

/**
 * 平台目录返回的「最高可用音质」旁注。
 * 只有酷狗目录携带可用性信号（320hash / sqhash 非空 = 该档位确实可取），
 * 其余平台没有等价字段，宁缺毋滥——不猜、不编，没信号就不显示。
 */
function qualityHint(t: RawPlatformTrack): string | null {
  const np = t.nativeParams as Record<string, unknown> | undefined;
  if (!np) return null;
  const flac = typeof np.hashFlac === "string" && np.hashFlac.trim().length > 0;
  const h320 = typeof np.hash320 === "string" && np.hash320.trim().length > 0;
  if (flac) return "SQ";
  if (h320) return "320k";
  return null;
}

function EqBars() {
  return (
    <span className="inline-flex h-4 items-end gap-[2px]" aria-label="正在播放">
      {[0, 1, 2].map((i) => (
        <span key={i} className="eq-bar h-full w-[3px] rounded-sm bg-[var(--holo-red)]" style={{ animationDelay: `${i * .13}s` }} />
      ))}
    </span>
  );
}

function LoadingSkeleton() {
  return (
    <div className="holo-card rounded-2xl p-4">
      <div className="mb-3 flex items-center gap-2 text-xs text-[var(--holo-text-subtle)]"><Loader2 className="h-4 w-4 animate-spin text-[var(--holo-red)]" />正在连接平台目录…</div>
      {Array.from({ length: 6 }).map((_, i) => <div key={i} className="mb-2 flex gap-3"><span className="h-11 w-11 rounded-xl holo-skeleton" /><span className="flex-1 space-y-2 py-1"><span className="block h-3 w-2/5 holo-skeleton"/><span className="block h-2.5 w-1/3 holo-skeleton"/></span></div>)}
    </div>
  );
}

export default function TrackList({ tracks, currentKey, isPlaying, favKeys, failedKeys, isLoading, emptyText="暂无曲目", showRank=false, showPlayCount=false, onPlay, onToggleFav, onAddQueue, onAddPlaylist, onArtistClick, onMore, multiSelectEnabled, selectedKeys, onToggleSelect, onToggleSelectAll, onBatchAddPlaylist, onBatchAddQueue, onBatchDelete }: TrackListProps) {
  /** 多选模式：开启且父级提供了选中态管理 */
  const multiSelect = !!multiSelectEnabled && !!onToggleSelect;
  const selected = selectedKeys ?? new Set<string>();

  if (isLoading) return <LoadingSkeleton />;
  if (!tracks.length) return <div className="holo-card flex min-h-[210px] flex-col items-center justify-center rounded-2xl px-6 text-center"><Disc3 className="mb-3 h-7 w-7 text-[var(--holo-text-subtle)]"/><p className="text-sm font-semibold text-[var(--holo-text-strong)]">{emptyText}</p><p className="mt-1 text-xs text-[var(--holo-text-muted)]">目录与解析相互独立；系统只播放已校验的平台原生 ID。</p></div>;

  /** 合并播放次数徽标（同一首歌连播 N 次时展示，单次播放不显示以保持列表清爽） */
  const countBadge = (t: RawPlatformTrack) => {
    const n = showPlayCount ? Number(t.playCount) || 0 : 0;
    if (n < 2) return null;
    return (
      <em className="flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--holo-tint-10)] px-1.5 py-0.5 font-mono text-[9px] not-italic font-bold text-[var(--holo-red)]" title={HISTORY_TEXT.playTimes(n)}>
        <Repeat className="h-2.5 w-2.5" />
        {n}
      </em>
    );
  };

  const row = (t: RawPlatformTrack, i: number, mobile: boolean) => {
    const key=trackKey(t.platformId,t.id), active=key===currentKey, fav=favKeys.has(key), failed=!!failedKeys?.has(key), p=getPlatform(t.platformId);
    const artists=t.artists.map(a=>a.name).join(" / ")||"未知歌手";
    if (mobile) return (
      /* 手机端行样式对标网易云「歌曲列表」实测结构：
       * #(序号/播放动效) | 44px 圆角封面 | 歌名(常规字重) + 「歌手 · 专辑」一行灰字 | 时长 | ♥ ⋮
       * 之前是 封面 | 三行文案（含平台徽标行 + 时长行）| 右侧 2~4 个竖排按钮，
       * 一行里塞了两层信息密度，视觉上像三行表——正是用户反馈的"高度压缩、不美观"根源。
       * 加入队列/加入歌单除了收进 ⋮ 面板，也可直接左滑行唤出（SwipeRow），
       * 单手听歌时不必精确点到右侧那两个 18px 图标。 */
      <SwipeRow
        key={`${key}-${i}`}
        className="border-b border-[var(--holo-divider)] last:border-0"
        ariaLabel={`播放 ${t.name}`}
        onOpen={() => (multiSelect ? onToggleSelect?.(t) : onPlay(t, i))}
        onLongPress={onMore ? () => onMore(t) : undefined}
        actions={[
          ...(onAddQueue
            ? [{
                key: "queue",
                label: "下一首",
                icon: <ListPlus className="h-4 w-4" />,
                tone: "neutral" as const,
                onTrigger: () => onAddQueue(t),
              }]
            : []),
          {
            key: "fav",
            label: fav ? "取消收藏" : "收藏",
            icon: <Heart className={`h-4 w-4 ${fav ? "fill-current" : ""}`} />,
            tone: "accent" as const,
            onTrigger: () => onToggleFav(t),
          },
          ...(onAddPlaylist
            ? [{
                key: "playlist",
                label: "歌单",
                icon: <FolderPlus className="h-4 w-4" />,
                tone: "neutral" as const,
                onTrigger: () => onAddPlaylist(t),
              }]
            : []),
        ]}
      >
        <div className={`group flex min-h-[58px] cursor-pointer items-center gap-2.5 px-3 py-1.5 ${active ? "bg-[var(--holo-surface-active)]" : "bg-[var(--holo-surface)]"}`}>
        {multiSelect && (
          <span
            onClick={(e) => { e.stopPropagation(); onToggleSelect?.(t); }}
            className="flex w-6 shrink-0 items-center justify-center"
            aria-label={selected.has(key) ? `取消选择 ${t.name}` : `选择 ${t.name}`}
          >
            <CheckSquare className={`h-4 w-4 ${selected.has(key) ? "text-[var(--holo-red)]" : "text-[var(--holo-text-muted)]"}`} />
          </span>
        )}
        <span className="w-6 shrink-0 text-center font-mono text-[11px] text-[var(--holo-text-muted)]">{active&&isPlaying?<EqBars/>:<b className={showRank&&i<3?"text-[var(--holo-red)]":"font-normal"}>{String(i+1).padStart(2,"0")}</b>}</span>
        <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md"><TrackCover src={t.picUrl||t.album?.picUrl} alt={t.name} className="h-full w-full"/><span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100"><Play className="h-4 w-4 fill-white text-white"/></span></span>
        <span className="min-w-0 flex-1"><span className={`flex items-center gap-1 truncate text-[14px] leading-tight ${active?"font-semibold text-[var(--holo-red)]":"font-normal text-[var(--holo-text-strong)]"}`}><b className="shrink-0 rounded-[3px] px-1 py-px font-mono text-[8px] not-italic leading-none text-white" style={{background:p?.color}}>{p?.short}</b><span className="truncate">{t.name}</span>{countBadge(t)}{failed&&<span role="img" aria-label="解析失败" title="解析失败 · 在「更多」里查看原因" className="flex shrink-0 items-center justify-center text-rose-500"><AlertTriangle className="h-3.5 w-3.5"/></span>}</span><span className="mt-1 block truncate text-[11px] leading-tight text-[var(--holo-text-muted)]"><span className="font-mono">{formatTime(t.duration||0)}</span> · {artists} · {t.album?.name||"未知专辑"}</span></span>
          {/* 行内操作 44×44（原 30×30）：触屏最小可达面积。
              收藏与「下一首 / 歌单」在左滑动作条里，这里只留最高频的两个不重复。
              时长并入副行开头：单独占一列要吃掉 36px，标题会从 184px 掉到 148px；
              放副行末尾又会被截断，放开头则永远可见。 */}
          <span className="-mr-1.5 flex shrink-0 items-center gap-0.5"><button onClick={e=>{e.stopPropagation();onToggleFav(t)}} aria-label={fav?"取消收藏":"收藏"} className={`flex h-11 w-11 items-center justify-center rounded-full ${fav?"text-[var(--holo-red)]":"text-[var(--holo-text-muted)]"}`}><Heart className={`h-5 w-5 ${fav?"fill-current":""}`}/></button>{onMore&&<button onClick={e=>{e.stopPropagation();onMore(t)}} aria-label={`更多操作：${t.name}`} className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--holo-text-muted)]"><MoreHorizontal className="h-5 w-5"/></button>}</span>
        </div>
      </SwipeRow>
    );
    return (
      <li key={`${key}-${i}`} onClick={()=>(multiSelect?onToggleSelect?.(t):onPlay(t,i))} tabIndex={0}
        onKeyDown={(e)=>{
          // 行本身可聚焦（tabIndex=0），但回车此前没有绑定：
          // 键盘用户能 Tab 到这一行，按 Enter 却毫无反应。
          // e.target 判断避免把行内收藏 / 更多按钮的 Enter/Space 也当成「播放」。
          if(e.target!==e.currentTarget) return;
          if(e.key==="Enter"||e.key===" "){e.preventDefault(); if(multiSelect){onToggleSelect?.(t);} else {onPlay(t,i);}}
        }}
        aria-label={`播放 ${t.name}`}
        className={`group grid min-h-[62px] cursor-pointer items-center gap-3 border-b border-[var(--holo-divider)] px-3 last:border-0 ${multiSelect?"grid-cols-[24px_34px_minmax(210px,2.4fr)_minmax(100px,1fr)_52px_82px] xl:grid-cols-[24px_34px_minmax(220px,2.3fr)_minmax(110px,.9fr)_minmax(110px,1fr)_52px_82px]":"grid-cols-[34px_minmax(210px,2.4fr)_minmax(100px,1fr)_52px_82px] xl:grid-cols-[34px_minmax(220px,2.3fr)_minmax(110px,.9fr)_minmax(110px,1fr)_52px_82px]"} ${active?"bg-[var(--holo-surface-active)]":"bg-[var(--holo-surface)] hover:bg-[var(--holo-surface-hover)]"}`}>
        {multiSelect && (
          <span
            onClick={(e) => { e.stopPropagation(); onToggleSelect?.(t); }}
            className="flex items-center justify-center"
            aria-label={selected.has(key) ? `取消选择 ${t.name}` : `选择 ${t.name}`}
          >
            <CheckSquare className={`h-4 w-4 ${selected.has(key) ? "text-[var(--holo-red)]" : "text-[var(--holo-text-muted)]"}`} />
          </span>
        )}
        <span className="text-center font-mono text-[11px] text-[var(--holo-text-muted)]">{active&&isPlaying?<EqBars/>:<b className={showRank&&i<3?"text-[var(--holo-red)]":"font-normal"}>{String(i+1).padStart(2,"0")}</b>}</span>
        <span className="flex min-w-0 items-center gap-3"><span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg"><TrackCover src={t.picUrl||t.album?.picUrl} alt={t.name} className="h-full w-full"/></span><span className="min-w-0"><span className={`flex items-center gap-1 truncate text-[13px] font-semibold ${active?"text-[var(--holo-red)]":"text-[var(--holo-text-strong)]"}`}><span className="truncate">{t.name}</span>{countBadge(t)}{failed&&<span role="img" aria-label="解析失败" title="解析失败 · 在「更多」里查看原因" className="flex shrink-0 items-center justify-center text-rose-500"><AlertTriangle className="h-3.5 w-3.5"/></span>}</span>
          {/* 原生 ID 不再占用视觉位（9px 低对比度且只有排障价值），
              改挂在 title 上：需要时悬停即可读到，列表本身回到「歌名 + 平台」。
              有真实信号时给一个音质旁注（酷狗 SQ/320k），取代被删掉的 ID 占位。 */}
          <span className="mt-1 flex items-center gap-1.5" title={`平台原生 ID：${t.id}`}><b className="rounded px-1 py-0.5 text-[9px] text-white" style={{background:p?.color}}>{p?.short}</b>{qualityHint(t)&&<em className="rounded border border-[var(--holo-border)] px-1 py-0.5 font-mono text-[9px] not-italic leading-none text-[var(--holo-text-muted)]">{qualityHint(t)}</em>}</span></span></span>
        <span className="truncate text-[12px] text-[var(--holo-text-muted)]">{onArtistClick?<button onClick={e=>{e.stopPropagation();onArtistClick(t.artists[0]?.name||"")}} className="truncate hover:text-[var(--holo-red)] hover:underline">{artists}</button>:artists}</span>
        <span className="hidden truncate text-[11px] text-[var(--holo-text-muted)] xl:block">{t.album?.name||"—"}</span>
        <span className="text-right font-mono text-[11px] text-[var(--holo-text-muted)]">{formatTime(t.duration||0)}</span>
        <span className={`flex justify-center gap-1 ${fav?"opacity-100":"opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}><button onClick={e=>{e.stopPropagation();onToggleFav(t)}} aria-label={fav?"取消收藏":"收藏"} className={`flex h-8 w-8 items-center justify-center rounded-full ${fav?"text-[var(--holo-red)]":"text-[var(--holo-text-muted)]"}`}><Heart className={`h-4 w-4 ${fav?"fill-current":""}`}/></button><button onClick={e=>{e.stopPropagation();onAddQueue(t)}} aria-label={`下一首播放：${t.name}`} className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--holo-text-muted)]" title="加入队列"><ListPlus className="h-4 w-4"/></button>{onMore&&<button onClick={e=>{e.stopPropagation();onMore(t)}} aria-label={`更多操作：${t.name}`} className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--holo-text-muted)]" title="更多操作"><MoreHorizontal className="h-4 w-4"/></button>}{onAddPlaylist&&<button onClick={e=>{e.stopPropagation();onAddPlaylist(t)}} aria-label={`加入歌单：${t.name}`} className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--holo-text-muted)]" title="加入歌单"><FolderPlus className="h-4 w-4"/></button>}</span>
      </li>
    );
  };

  const allSelected = tracks.length > 0 && tracks.every((t) => selected.has(trackKey(t.platformId, t.id)));
  const selectedCount = tracks.filter((t) => selected.has(trackKey(t.platformId, t.id))).length;
  const selectedTracks = tracks.filter((t) => selected.has(trackKey(t.platformId, t.id)));

  /** 多选模式的顶部条：标题态 + 全选（对标 10 号稿高保规格） */
  const multiTopBar = multiSelect ? (
    <div className="flex items-center justify-between gap-2 border-b border-[var(--holo-border)] bg-[var(--holo-surface-sunken)] px-4 py-2">
      <span className="text-[13px] font-bold text-[var(--holo-text-strong)]">选择歌曲</span>
      <button
        type="button"
        onClick={() => onToggleSelectAll?.(!allSelected)}
        className="text-[12px] font-bold text-[var(--holo-red)] transition hover:opacity-80"
        data-testid="select-all"
      >
        {allSelected ? "取消全选" : "全选"}
      </button>
    </div>
  ) : null;

  /** 多选模式的底部批量条：已选计数 + 加入歌单/加入队列/删除（10 号稿规格） */
  const multiBottomBar = multiSelect ? (
    <div className="flex items-center justify-between gap-2 border-t border-[var(--holo-border)] bg-[var(--holo-surface-sunken)] px-4 py-2">
      <span className="text-[11px] font-semibold text-[var(--holo-text-strong)]">
        已选 {selectedCount} 首<span className="ml-1 font-normal text-[var(--holo-text-muted)]">共 {tracks.length} 首</span>
      </span>
      <div className="flex items-center gap-1.5">
        {onBatchAddPlaylist && (
          <button
            type="button"
            onClick={() => onBatchAddPlaylist(selectedTracks)}
            disabled={!selectedCount}
            className="flex items-center gap-1 rounded-full bg-[var(--holo-surface)] px-3 py-1 text-[11px] font-semibold text-[var(--holo-text-strong)] ring-1 ring-[var(--holo-border)] transition hover:bg-[var(--holo-surface-hover)] disabled:opacity-40"
          >
            <FolderPlus className="h-3.5 w-3.5" />加入歌单
          </button>
        )}
        {onBatchAddQueue && (
          <button
            type="button"
            onClick={() => onBatchAddQueue(selectedTracks)}
            disabled={!selectedCount}
            className="flex items-center gap-1 rounded-full bg-[var(--holo-surface)] px-3 py-1 text-[11px] font-semibold text-[var(--holo-text-strong)] ring-1 ring-[var(--holo-border)] transition hover:bg-[var(--holo-surface-hover)] disabled:opacity-40"
          >
            <ListPlus className="h-3.5 w-3.5" />加入队列
          </button>
        )}
        {onBatchDelete && (
          <button
            type="button"
            onClick={() => onBatchDelete(selectedTracks)}
            disabled={!selectedCount}
            className="flex items-center gap-1 rounded-full bg-[var(--holo-bad)] px-3 py-1 text-[11px] font-bold text-white transition hover:brightness-90 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />删除
          </button>
        )}
      </div>
    </div>
  ) : null;

  return (
    <div className="holo-card overflow-hidden rounded-2xl">
      {multiTopBar}
      <div className="hidden md:block">
        <div className={`grid h-10 items-center gap-3 border-b border-[var(--holo-border)] bg-[var(--holo-surface-sunken)] px-3 text-[10px] font-semibold text-[var(--holo-text-muted)] ${multiSelect?"grid-cols-[24px_34px_minmax(210px,2.4fr)_minmax(100px,1fr)_52px_82px] xl:grid-cols-[24px_34px_minmax(220px,2.3fr)_minmax(110px,.9fr)_minmax(110px,1fr)_52px_82px]":"grid-cols-[34px_minmax(210px,2.4fr)_minmax(100px,1fr)_52px_82px] xl:grid-cols-[34px_minmax(220px,2.3fr)_minmax(110px,.9fr)_minmax(110px,1fr)_52px_82px]"}`}>{multiSelect && <span className="flex justify-center"><CheckSquare className="h-3.5 w-3.5" /></span>}<span>#</span><span>歌曲</span><span>歌手</span><span className="hidden xl:block">专辑</span><span className="text-right">时长</span><span className="text-center">操作</span></div>
        <ul>{tracks.map((t,i)=>row(t,i,false))}</ul>
      </div>
      <ul className="md:hidden">{tracks.map((t,i)=>row(t,i,true))}</ul>
      <div className="flex justify-between bg-[var(--holo-surface-sunken)] px-4 py-2 text-[10px] text-[var(--holo-text-muted)]"><span className="flex items-center gap-1"><Radio className="h-3 w-3"/>平台目录直出 · ID 已保留</span><span>{tracks.length} 首</span></div>
      {multiBottomBar}
    </div>
  );
}
