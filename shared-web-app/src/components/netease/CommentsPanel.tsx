"use client";

import React, { useEffect, useState } from "react";
import { Flame, Loader2, MessageSquare, ThumbsUp } from "lucide-react";
import type { MusicInfo } from "@/types/music";
import { safeJsonFetch } from "@/lib/apiClient";

interface CommentItem {
  id: string;
  user: string;
  avatar?: string;
  content: string;
  likedCount: number;
  time: number;
}

/** 万以下显示原数（保证 +1 可见）；≥10w 才折成 w */
function formatLikes(n: number) {
  if (n >= 100000) return `${(n / 10000).toFixed(1)}w`;
  return n.toLocaleString();
}

function formatDate(ts: number) {
  if (!ts) return "";
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 网易云标志性的「热门评论」面板（深色舞台风格） */
export default function CommentsPanel({
  track,
  onTotalChange,
}: {
  track: MusicInfo | null;
  /** 评论总数回传（歌词页页签徽标 / 歌曲面板展示用） */
  onTotalChange?: (total: number) => void;
}) {
  /** 本地点赞（平台未提供免登录点赞接口）：保存为数组，避免 Set 的可变写法 */
  const [liked, setLiked] = useState<string[]>([]);

  /**
   * loading 由「已完成的曲目 key ≠ 当前曲目 key」在渲染期派生
   * （React 官方的 props 变化调整模式）：effect 内零同步 setState，
   * 切歌立刻回到骨架态，陈旧请求结果丢弃。
   */
  const trackKey = track ? `${track.platform}:${track.id}` : "";
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = !!track && loadedKey !== trackKey;
  const [error, setError] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [hot, setHot] = useState<CommentItem[]>([]);
  const [latest, setLatest] = useState<CommentItem[]>([]);
  const [matched, setMatched] = useState<string | null>(null);

  useEffect(() => {
    if (!track) return;
    let cancelled = false;
    safeJsonFetch("/api/music/comments", { musicInfo: track, limit: 20 }, 15000)
      .then((json) => {
        if (cancelled) return;
        if (!json.success) throw new Error(json.error || "评论加载失败");
        setTotal(json.total || 0);
        onTotalChange?.(json.total || 0);
        setHot(json.hot || []);
        setLatest(json.latest || []);
        setMatched(json.matchedName || null);
        setError(null);
      })
      .catch((e) => !cancelled && setError(e?.message || "评论加载失败"))
      .finally(() => {
        if (cancelled) return;
        setLiked([]); // 换歌：旧评论的本地点赞态作废，只认新列表
        setLoadedKey(trackKey);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackKey]);

  /** 本地点赞（平台未提供免登录点赞接口）：保存为数组，避免 Set 的可变写法 */
  const toggleLike = (c: CommentItem) => {
    setLiked((prev) => (prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id]));
  };

  const renderItem = (c: CommentItem) => {
    const likedNow = liked.includes(c.id);
    const shownLikes = c.likedCount + (likedNow ? 1 : 0);
    return (
      <li key={c.id} className="flex gap-3 border-b border-white/5 py-3">
        {c.avatar ? (
          <span className="relative block h-8 w-8 shrink-0 overflow-hidden rounded-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={c.avatar} alt="" className="h-full w-full object-cover" loading="lazy" />
          </span>
        ) : (
          <span className="h-8 w-8 shrink-0 rounded-full bg-white/10" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs text-[#7bb7ff]">{c.user}</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-white/85">{c.content}</p>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-white/40">
            <span>{formatDate(c.time)}</span>
            <button
              type="button"
              onClick={() => toggleLike(c)}
              aria-pressed={likedNow}
              aria-label={likedNow ? "取消点赞" : "给这条评论点赞"}
              title={likedNow ? "取消点赞" : "点赞"}
              className={`flex items-center gap-1 rounded-full px-1.5 py-0.5 transition ${
                likedNow ? "text-[#ff6b3d]" : "text-white/40 hover:bg-white/10 hover:text-white/70"
              }`}
            >
              <ThumbsUp className={`h-3 w-3 ${likedNow ? "fill-current" : ""}`} />
              {formatLikes(shownLikes)}
            </button>
          </div>
        </div>
      </li>
    );
  };

  return (
    <div className="no-scrollbar h-full overflow-y-auto px-2">
      <div className="sticky top-0 z-10 flex items-center gap-2 bg-black/40 py-2 text-sm font-semibold text-white backdrop-blur">
        <MessageSquare className="h-4 w-4 text-[#ff4d4d]" />
        评论
        <span className="text-xs font-normal text-white/50">共 {total.toLocaleString()} 条</span>
      </div>
      {matched && (
        <p className="mb-2 rounded bg-white/5 px-2 py-1 text-[11px] text-white/50">
          评论来自网易云同一首歌：{matched}
        </p>
      )}

      {loading && (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-white/50">
          <Loader2 className="h-4 w-4 animate-spin" /> 正在加载评论…
        </div>
      )}
      {error && <p className="py-16 text-center text-sm text-white/50">{error}</p>}
      {!loading && !error && hot.length === 0 && latest.length === 0 && (
        <p className="py-16 text-center text-sm text-white/40">暂无评论</p>
      )}

      {hot.length > 0 && (
        <>
          <h4 className="mt-2 flex items-center gap-1 text-xs font-semibold text-white/70">
            <Flame className="h-3.5 w-3.5 text-[#ff6b3d]" /> 精彩评论
          </h4>
          <ul>{hot.map(renderItem)}</ul>
        </>
      )}
      {latest.length > 0 && (
        <>
          <h4 className="mt-4 text-xs font-semibold text-white/70">最新评论</h4>
          <ul>{latest.map(renderItem)}</ul>
        </>
      )}
    </div>
  );
}
