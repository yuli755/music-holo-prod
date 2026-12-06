"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Clock,
  Heart,
  ImageDown,
  Link2,
  ListPlus,
  MessageSquare,
  Settings,
  Signal,
  X,
} from "lucide-react";
import type { MusicInfo } from "@/types/music";
import { PLATFORM_MAP } from "@/lib/platforms";
import { cx } from "@/components/ui";

/**
 * 歌曲操作面板（对标网易云「更多菜单」+ QQ 歌曲操作面板的结构）
 * ------------------------------------------------------------------
 * 结构参照两家实测抓取：
 *   头部（歌名 + 歌手 · 专辑 + 平台徽标）
 *   → 快捷图标行（网易云 4 图标范式：收藏 / 下载 / 分享 / 一起听；
 *     这里替换为 MusicHolo 真实拥有的动作：收藏 / 加入队列 / 分享 / 定时）
 *   → 列表行（歌手 / 专辑 / 评论 / 音质与音源 / 播放设置……只列真实能力）
 */

const SLEEP_PRESETS = [15, 30, 60, 90];

interface TrackActionSheetProps {
  track: MusicInfo;
  isFav: boolean;
  onToggleFav: () => void;
  /** 加入播放队列（队尾追加）；不传则不显示该快捷图标（如歌词页当前曲目已在队列） */
  onAddToQueue?: () => void;
  /** 复制分享文案（曲目 + 平台，小程序/App 内分享） */
  onCopyLink: () => void;
  /** 打开音质与音源切换面板 */
  onOpenQualitySource: () => void;
  /** 打开设置中心 */
  onOpenSettings?: () => void;
  /** 查看评论（调用方打开评论区） */
  onOpenComments?: () => void;
  /** 生成歌词海报（歌词页窄屏下顶栏放不下，收进本面板） */
  onOpenPoster?: () => void;
  /** 当前曲目解析失败：面板第一行给「查看原因」的 44px 入口
   *  （列表里那个 14px 小三角只有 26px 热区，手指点不中） */
  failed?: boolean;
  onShowFailure?: () => void;
  commentCount?: number | null;
  onArtistClick?: (name: string) => void;
  /** 定时关闭当前剩余分钟（0 = 关闭）；传入即渲染快捷档（对标 QQ 面板的定时快捷行） */
  sleepMinutes?: number;
  onSleepMinutes?: (n: number) => void;
  onClose: () => void;
}

export default function TrackActionSheet(props: TrackActionSheetProps) {
  const {
    track,
    isFav,
    onToggleFav,
    onAddToQueue,
    onCopyLink,
    onOpenQualitySource,
    onOpenSettings,
    onOpenComments,
    commentCount,
    onArtistClick,
    onOpenPoster,
    failed,
    onShowFailure,
    sleepMinutes,
    onSleepMinutes,
    onClose,
  } = props;

  const [copied, setCopied] = useState(false);
  const platform = PLATFORM_MAP[track.platform];

  const copyLink = () => {
    onCopyLink();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const quickActions: Array<{
    id: string;
    label: string;
    Icon: React.ElementType;
    onClick: () => void;
    active?: boolean;
  }> = [
    { id: "fav", label: isFav ? "已收藏" : "收藏", Icon: Heart, active: isFav, onClick: onToggleFav },
    ...(onAddToQueue ? [{ id: "queue", label: "加入队列", Icon: ListPlus, onClick: onAddToQueue }] : []),
    { id: "share", label: copied ? "已复制" : "分享", Icon: copied ? Check : Link2, onClick: copyLink },
    { id: "quality", label: "音质音源", Icon: Signal, onClick: onOpenQualitySource },
  ];

  const rows: Array<{ id: string; icon: React.ElementType; label: string; value?: string; onClick?: () => void; hint?: string; danger?: boolean }> = [];
  if (failed && onShowFailure) {
    rows.push({
      id: "failure",
      icon: AlertTriangle,
      label: "解析失败",
      value: "查看原因",
      onClick: onShowFailure,
      hint: "诊断",
      danger: true,
    });
  }
  rows.push(
    {
      id: "artist",
      icon: ChevronRight,
      label: "歌手",
      value: track.artist,
      onClick: onArtistClick ? () => onArtistClick(track.artist) : undefined,
    },
    { id: "album", icon: ChevronRight, label: "专辑", value: track.album || "未知专辑" }
  );
  if (onOpenComments) {
    rows.push({
      id: "comments",
      icon: MessageSquare,
      label: "评论",
      value:
        commentCount === null || commentCount === undefined
          ? "网易云社区"
          : commentCount > 0
            ? `${commentCount.toLocaleString()} 条`
            : "暂无评论",
      onClick: onOpenComments,
      hint: commentCount && commentCount > 0 ? commentCount.toLocaleString() : undefined,
    });
  }
  rows.push(
    { id: "quality", icon: Signal, label: "音质与音源", hint: "跨平台换源", onClick: onOpenQualitySource },
    { id: "settings", icon: Settings, label: "播放设置", hint: "歌词 / 音质 / 动效", onClick: onOpenSettings }
  );
  if (onOpenPoster) {
    rows.push({ id: "poster", icon: ImageDown, label: "歌词海报", hint: "当前句 · 导出 PNG", onClick: onOpenPoster });
  }

  return (
    <div className="animate-fade-in fixed inset-0 z-[76] flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="关闭"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/45 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="歌曲操作"
        className="relative flex max-h-[82vh] w-full max-w-[420px] flex-col overflow-hidden rounded-t-3xl bg-[var(--holo-surface)] shadow-[0_-8px_40px_rgba(20,24,48,0.22)] sm:rounded-3xl"
      >
        {/* 头部：曲目身份 */}
        <header className="shrink-0 border-b border-[var(--holo-border)] px-5 pb-3 pt-4">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[15px] font-bold text-[var(--holo-text-strong)]">{track.name}</h2>
              <p className="truncate text-xs text-[var(--holo-text-subtle)]">
                {track.artist} · {track.album || "单曲"}
              </p>
            </div>
            <span
              className="mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold"
              style={{
                background: `${platform?.color ?? "#888"}14`,
                color: platform?.color ?? "#666",
              }}
            >
              {platform?.short ?? track.platform}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭面板"
               data-testid="track-actions-close"
              className="-mr-1 mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full p-1 text-[var(--holo-text-subtle)] active:scale-95 transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-muted)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-5">
          {/* 快捷图标行（网易云 4 图标范式） */}
          <div className="grid grid-cols-4 gap-1 border-b border-[var(--holo-border)] px-4 py-3">
            {quickActions.map((a) => (
              <button
                key={a.id}
                data-testid={`track-action-${a.id}`}
                type="button"
                onClick={() => {
                  a.onClick();
                  // 动作类快捷项执行后自动收起面板（收藏除外：允许连点确认状态）
                  if (a.id !== "fav" && a.id !== "share") onClose();
                }}
                className={cx(
                  "flex flex-col items-center gap-1.5 rounded-xl py-2 transition",
                  a.active ? "text-[var(--holo-red)]" : "text-[var(--holo-text-muted)] hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-red)]"
                )}
              >
                <a.Icon className={cx("h-5 w-5", a.active && a.id === "fav" && "fill-current")} />
                <span className="text-[11px] font-semibold">{a.label}</span>
              </button>
            ))}
          </div>

          {/* 定时关闭快捷档（对标 QQ 面板把「定时关闭」放进快捷行的做法） */}
          {typeof sleepMinutes === "number" && onSleepMinutes && (
            <div className="flex items-center gap-2 border-b border-[var(--holo-border)] px-5 py-2.5">
              <Clock className="h-4 w-4 shrink-0 text-[var(--holo-text-subtle)]" />
              <span className="shrink-0 text-[13px] font-semibold text-[var(--holo-text-muted)]">定时关闭</span>
              <div className="ml-auto flex items-center gap-1">
                {SLEEP_PRESETS.map((m) => (
                  <button
                    key={m}
                     data-testid={`sleep-preset-${m}`}
                    type="button"
                    onClick={() => onSleepMinutes(m)}
                    className={cx(
                      "rounded-full px-2 py-1 text-[10px] font-bold transition",
                      sleepMinutes === m
                        ? "bg-[var(--holo-surface-active)] text-[var(--holo-red)]"
                        : "bg-[var(--holo-surface-hover)] text-[var(--holo-text-subtle)] hover:bg-[var(--holo-surface-hover)]"
                    )}
                    aria-pressed={sleepMinutes === m}
                  >
                    {m}分
                  </button>
                ))}
                {sleepMinutes > 0 && (
                  <button
                    type="button"
                    data-testid="sleep-off"
                     onClick={() => onSleepMinutes(0)}
                    className="rounded-full bg-[var(--holo-surface-hover)] px-2 py-1 text-[10px] font-bold text-[var(--holo-text-subtle)] transition hover:bg-[var(--holo-surface-hover)]"
                  >
                    关闭
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 列表行：每行 ≥44px（Android 48dp / iOS 44pt 的最小热区） */}
          <div className="px-4 pt-1">
            {rows.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={r.onClick}
                disabled={!r.onClick}
                data-testid={`track-action-row-${r.id}`}
                className={cx(
                  "flex min-h-11 w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition",
                  r.onClick ? "hover:bg-[var(--holo-surface-hover)]" : "cursor-default"
                )}
              >
                <r.icon className={cx("h-4 w-4 shrink-0", r.danger ? "text-rose-700" : "text-[var(--holo-text-subtle)]")} />
                <span className={cx("w-14 shrink-0 text-[13px] font-semibold", r.danger ? "text-rose-700" : "text-[var(--holo-text-muted)]")}>{r.label}</span>
                <span className={cx("min-w-0 flex-1 truncate text-[13px]", r.danger ? "font-semibold text-rose-700" : "text-[var(--holo-text-strong)]")}>{r.value ?? ""}</span>
                {r.hint && r.id !== "comments" && (
                  <span className={cx("shrink-0 text-[10px]", r.danger ? "text-rose-700" : "text-[var(--holo-text-subtle)]")}>{r.hint}</span>
                )}
                {r.onClick && <ChevronRight className={cx("h-3.5 w-3.5 shrink-0", r.danger ? "text-rose-700" : "text-[var(--holo-text-subtle)]")} />}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
