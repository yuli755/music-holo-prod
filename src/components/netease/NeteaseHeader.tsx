"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Search,
  Clock3,
  Flame,
  Disc3,
  LibraryBig,
  Compass,
  Settings,
  UserRound,
  Code2,
  Radio,
  LogOut,
  User as UserIcon,
  Heart,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Shield,
  X,
} from "lucide-react";
import HoloLogo from "./HoloLogo";
import type { ViewKey } from "@/lib/constants";
import { PLATFORMS, type PlatformId } from "@/lib/platforms";
import Dropdown from "@/components/ui/Dropdown";

/** 全站视图标识：与 lib/constants 的 VIEW 保持单一来源 */
export type ViewId = ViewKey;

/** 顶栏子导航条目（对标网易云「发现音乐」下的 推荐/排行榜/歌单/歌手 二级导航） */
export interface SubNavItem {
  id: string;
  label: string;
}

interface NeteaseHeaderProps {
  view: ViewId;
  onViewChange: (v: ViewId) => void;
  keyword: string;
  onKeywordChange: (k: string) => void;
  onSearch: () => void;
  onOpenScript: () => void;
  onOpenStage?: () => void;
  onOpenBench: () => void;
  hasTrack: boolean;
  platformName: string;
  themePrimary?: string;
  themeSecondary?: string;
  /** 子导航（发现/音乐库域显示；无则整行隐藏，杜绝空栏） */
  subNav?: SubNavItem[];
  subNavActiveId?: string;
  onSubNav?: (id: string) => void;
  /** 目录平台（发现/音乐库域在子导航行内提供切换） */
  platform?: PlatformId;
  onSelectPlatform?: (p: PlatformId) => void;
  sourceSupports?: (p: PlatformId) => boolean;
  user?: { id: number; username: string; displayName?: string | null; avatar?: string | null; isAdmin?: boolean } | null;
  onOpenAuth?: () => void;
  onLogout?: () => void;
  /** 附加行（搜索域的平台范围标签） */
  children?: React.ReactNode;
}

/** 顶栏主导航：全站唯一主导航（左右侧栏已删除，IA 仅存在于顶栏） */
const NAV: { id: ViewId; label: string; icon: React.ElementType }[] = [
  { id: "discover", label: "发现音乐", icon: Compass },
  { id: "library", label: "音乐库", icon: LibraryBig },
  { id: "me", label: "个人中心", icon: UserRound },
  { id: "settings", label: "设置中心", icon: Settings },
];

/** 隐式视图归属：搜索/歌手页高亮「发现音乐」 */
export function navOwnerOf(view: ViewId): ViewId {
  if (view === "search" || view === "artist") return "discover";
  if (view === "favorites" || view === "history") return "me";
  return view;
}

/** 搜索历史 localStorage key */
const SEARCH_HISTORY_KEY = "music-holo-search-history-v1";
/** 热门搜索词：真实热门歌手/曲风，无后端时也可靠展示 */
const HOT_SEARCH_TERMS = [
  "周杰伦", "林俊杰", "陈奕迅", "邓紫棋", "李荣浩",
  "Taylor Swift", "Adele", "薛之谦", "五月天", "民谣 治愈",
];

function loadHistory(): string[] {
  if (typeof window === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) ?? "[]") as string[]; } catch { return []; }
}

function saveHistory(list: string[]) {
  try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, 10))); } catch { /* noop */ }
}

/** 搜索联想面板：历史记录 + 热门搜索，聚焦时展开 */
function SearchSuggestPanel({
  keyword,
  onSelect,
}: {
  keyword: string;
  onSelect: (kw: string) => void;
}) {
  const [history, setHistory] = useState<string[]>(loadHistory);
  const [hotExpanded, setHotExpanded] = useState(false);
  const filtered = keyword.trim()
    ? history.filter((h) => h.toLowerCase().includes(keyword.trim().toLowerCase()))
    : history;

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    saveHistory([]);
    setHistory([]);
  };

  /** 删除单条搜索历史（网易云的单条清理；不必为了去一条而清空全部） */
  const handleRemove = (e: React.MouseEvent, kw: string) => {
    e.stopPropagation();
    e.preventDefault();
    const next = loadHistory().filter((x) => x !== kw);
    saveHistory(next);
    setHistory(next);
  };

  const displayedHot = hotExpanded ? HOT_SEARCH_TERMS : HOT_SEARCH_TERMS.slice(0, 5);

  return (
    <div
      className="absolute left-1/2 -translate-x-1/2 sm:translate-x-0 sm:left-auto sm:right-0 top-full z-50 mt-1.5 w-[min(300px,calc(100vw-28px))] sm:w-[320px] overflow-hidden rounded-2xl border border-[var(--holo-border)] bg-[var(--holo-surface)] shadow-[0_16px_40px_rgba(31,35,66,.18)] animate-fade-in"
      role="listbox"
      aria-label="搜索建议"
    >
      {filtered.length > 0 && (
        <div className="border-b border-[var(--holo-border)] p-2">
          <div className="mb-1 flex items-center justify-between px-1.5">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold text-[var(--holo-text-subtle)]">
              <Clock3 className="h-3 w-3" /> 搜索历史
            </span>
            <button
              onMouseDown={handleClear}
              className="text-[10px] text-[var(--holo-text-subtle)] transition hover:text-[var(--holo-red)]"
              aria-label="清除搜索历史"
            >
              清除
            </button>
          </div>
          <div className="max-h-[130px] overflow-y-auto no-scrollbar">
            {filtered.slice(0, 5).map((h) => (
              <div key={h} className="group flex w-full items-center rounded-lg transition hover:bg-[var(--holo-surface-hover)]">
                <button
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onSelect(h);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-[12px] text-[var(--holo-text-strong)]"
                >
                  <Search className="h-3 w-3 shrink-0 text-[var(--holo-text-subtle)]" />
                  <span className="truncate">{h}</span>
                </button>
                {/* 单条删除：常驻可见（触屏没有 hover），弱化到不抢视觉 */}
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label={`删除搜索历史 ${h}`}
                  onMouseDown={(e) => handleRemove(e, h)}
                  className="mr-1 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--holo-text-subtle)] opacity-60 transition hover:bg-black/5 hover:text-[var(--holo-red)] hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="p-2.5">
        <div className="mb-1.5 flex items-center justify-between px-1">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold text-[var(--holo-text-subtle)]">
            <Flame className="h-3 w-3 text-orange-400" /> 热门搜索
          </span>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              setHotExpanded((v) => !v);
            }}
            className="flex items-center gap-0.5 text-[10px] font-medium text-[var(--holo-text-subtle)] transition hover:text-[var(--holo-red)]"
          >
            <span>{hotExpanded ? "收起" : "更多"}</span>
            <ChevronDown className={`h-3 w-3 transition-transform duration-200 ${hotExpanded ? "rotate-180" : ""}`} />
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5 px-0.5">
          {displayedHot.map((t, i) => (
            <button
              key={t}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(t);
              }}
              className={`flex max-w-[130px] items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] transition hover:border-[var(--holo-red)]/40 hover:text-[var(--holo-red)] ${
                i < 3
                  ? "border-[var(--holo-red)]/25 bg-[var(--holo-red)]/5 font-medium text-[var(--holo-red)]"
                  : "border-[var(--holo-border)] bg-[var(--holo-surface-sunken)] text-[var(--holo-text-muted)]"
              }`}
            >
              {i < 3 && <span className="text-[9.5px] font-bold opacity-80">{i + 1}</span>}
              <span className="truncate">{t}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function NeteaseHeader({
  view,
  onViewChange,
  keyword,
  onKeywordChange,
  onSearch,
  onOpenScript,
  onOpenStage,
  onOpenBench,
  hasTrack,
  platformName,
  themePrimary = "#c20c0c",
  themeSecondary = "#a80710",
  subNav,
  subNavActiveId,
  onSubNav,
  platform,
  onSelectPlatform,
  sourceSupports,
  user,
  onOpenAuth,
  onLogout,
  children,
}: NeteaseHeaderProps) {
  const activeOwner = navOwnerOf(view);
  const activePlatform = PLATFORMS.find((p) => p.id === platform);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const blurTimer = useRef<number | null>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const subNavScrollRef = useRef<HTMLDivElement>(null);
  /** 移动端 / 桌面端两个搜索框（同一时刻只有一个可见） */
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);
  const desktopSearchRef = useRef<HTMLInputElement | null>(null);
  const prevViewRef = useRef(view);

  /**
   * 进入搜索视图时自动聚焦输入框（对标网易云：从小窗/其他页跳到搜索
   * 直接就能打字，不必再点一下）。两个搜索框按可见性挑一个。
   */
  useEffect(() => {
    if (prevViewRef.current !== view && view === "search") {
      const el =
        desktopSearchRef.current && desktopSearchRef.current.offsetParent
          ? desktopSearchRef.current
          : mobileSearchRef.current;
      el?.focus();
      el?.select();
    }
    prevViewRef.current = view;
  }, [view]);

  const scrollSubNav = (dir: -1 | 1) => {
    subNavScrollRef.current?.scrollBy({ left: dir * 180, behavior: "smooth" });
  };

  /** 点击外部或按 Esc 关闭用户菜单 */
  useEffect(() => {
    if (!userMenuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [userMenuOpen]);

  /** 提交/选中关键词：写入本地历史并触发搜索 */
  const submitKeyword = useCallback(
    (kw: string) => {
      const q = kw.trim();
      if (!q) return;
      onKeywordChange(q);
      saveHistory([q, ...loadHistory().filter((h) => h !== q)]);
      onSearch();
      setSuggestOpen(false);
    },
    [onKeywordChange, onSearch]
  );

  useEffect(() => () => { if (blurTimer.current) window.clearTimeout(blurTimer.current); }, []);

  return (
    <header
      className="sticky top-0 z-40 border-b border-white/15 text-white shadow-[0_8px_28px_rgba(42,35,78,0.2)]"
      style={{ background: `linear-gradient(105deg, ${themeSecondary}, ${themePrimary} 52%, ${themeSecondary})` }}
    >
      {/* 深色下压暗顶栏：品牌渐变在夜间是整屏最亮的一块，
          会压过正文。只压背景，不碰文字（文字层在它之后渲染）。 */}
      <div className="pointer-events-none absolute inset-0 hidden bg-black/35 dark:block" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-60">
        <div className="absolute -left-10 -top-24 h-48 w-72 rounded-full bg-white/10 blur-3xl" />
        <div className="absolute right-[24%] top-0 h-full w-px bg-gradient-to-b from-transparent via-white/15 to-transparent" />
      </div>

      {/* 主导航行：全断点可见（小屏仅图标），左侧栏由此彻底退役 */}
      <div className="relative mx-auto flex h-[52px] max-w-[1240px] items-center gap-1.5 px-2.5 sm:h-[56px] sm:gap-3 sm:px-4 lg:gap-4 lg:px-6">
        {/* Logo */}
        <button
          onClick={() => onViewChange("discover")}
          className="group flex h-9 shrink-0 items-center gap-2 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-white/90"
          aria-label="Music Holo 首页"
        >
          <span className="relative flex h-9 w-9 items-center justify-center rounded-xl shadow-sm transition-transform duration-300 group-hover:scale-105">
            <HoloLogo size={32} />
          </span>
          <span className="hidden text-[15px] font-extrabold leading-none tracking-wide md:block">
            Music Holo
          </span>
        </button>

        {/* 主导航（仅 sm 以上常驻）：手机上这四个目的地全部收进底部导航，
            顶栏这一行留给搜索框，避免 52px 里挤六个控件导致点不中 */}
        <nav className="hidden items-center gap-0.5 sm:flex" aria-label="主导航">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = activeOwner === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onViewChange(item.id)}
                aria-current={active ? "page" : undefined}
                className={`relative flex h-8 items-center gap-1 rounded-lg px-2 text-[12px] transition-all duration-200 sm:h-9 sm:gap-1.5 sm:px-2.5 sm:text-[13px] ${
                  active
                    ? "bg-white/20 font-semibold text-white"
                    : "text-white/75 hover:bg-white/10 hover:text-white"
                }`}
                title={item.label}
              >
                <Icon className="h-3.5 w-3.5 sm:h-[15px] sm:w-[15px]" />
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* 移动端固定搜索框：常驻占满 Logo 之外的整段空间。
            原先这里是四个文字导航项，在 52px 行高里挤成一行必然点不中；
            那四个目的地已全部迁到桌面端导航与底部导航，这里只留搜索。 */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitKeyword(keyword);
          }}
          className="relative ml-auto flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-full border border-white/25 bg-white/95 pl-2.5 pr-1 transition-all focus-within:border-white focus-within:shadow-[0_0_0_3px_rgba(255,255,255,0.18)] sm:hidden"
          role="search"
        >
          <Search className="h-[14px] w-[14px] shrink-0 text-[#9a6370]" />
          <input
            ref={mobileSearchRef}
            value={keyword}
            onChange={(e) => onKeywordChange(e.target.value)}
            onFocus={() => {
              if (blurTimer.current) window.clearTimeout(blurTimer.current);
              setSuggestOpen(true);
            }}
            onBlur={() => {
              blurTimer.current = window.setTimeout(() => setSuggestOpen(false), 120);
            }}
            placeholder="搜索歌曲、歌手"
            aria-label="搜索歌曲、歌手或专辑"
            className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-[12px] leading-normal text-[var(--holo-text-strong)] outline-none placeholder:text-[var(--holo-text-subtle)]"
          />
          <button
            type="submit"
            aria-label="开始搜索"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#d72436] to-[#a90918] text-white shadow-sm transition hover:brightness-110"
          >
            <Search className="h-3 w-3" />
          </button>
          {suggestOpen && <SearchSuggestPanel keyword={keyword} onSelect={submitKeyword} />}
        </form>

        {/* 搜索框：靠右，所有断点可用；聚焦展开联想面板（历史+热门） */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitKeyword(keyword);
          }}
          className="relative ml-auto hidden h-8 w-[140px] items-center gap-1.5 rounded-full border border-white/25 bg-white/95 pl-2.5 pr-1 transition-all focus-within:border-white focus-within:shadow-[0_0_0_3px_rgba(255,255,255,0.18)] sm:h-9 sm:w-[170px] sm:pl-3 sm:pr-1.5 md:flex lg:w-[220px] xl:w-[260px]"
          role="search"
        >
          <Search className="h-[14px] w-[14px] shrink-0 text-[#9a6370]" />
          <input
            ref={desktopSearchRef}
            value={keyword}
            onChange={(e) => onKeywordChange(e.target.value)}
            onFocus={() => {
              if (blurTimer.current) window.clearTimeout(blurTimer.current);
              setSuggestOpen(true);
            }}
            onBlur={() => {
              blurTimer.current = window.setTimeout(() => setSuggestOpen(false), 120);
            }}
            placeholder={`搜索${platformName}歌曲、歌手`}
            aria-label="搜索歌曲、歌手或专辑"
            className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-xs leading-normal text-[var(--holo-text-strong)] outline-none placeholder:text-[var(--holo-text-subtle)] sm:text-[13px]"
          />
          <button
            type="submit"
            aria-label="开始搜索"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#d72436] to-[#a90918] text-white shadow-sm transition hover:brightness-110 sm:h-7 sm:w-7"
          >
            <Search className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
          </button>
          {suggestOpen && (
            <SearchSuggestPanel keyword={keyword} onSelect={submitKeyword} />
          )}
        </form>

        {/* 功能按钮：手机上收为简洁纯图标按钮，避免挤占搜索框宽度 */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          {user?.isAdmin && (
            <button
              type="button"
              data-testid="admin-console-quick-entry"
              onClick={() => { window.location.href = "/admin"; }}
              className="holo-button flex h-8 items-center gap-1 rounded-full border border-amber-200/60 bg-amber-100/90 px-2 text-[10px] font-bold text-amber-900 shadow-sm transition hover:bg-amber-200 sm:h-9 sm:px-2.5"
              title="打开管理控制台"
            >
              <Shield className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">管理控制台</span>
            </button>
          )}
          <button
            onClick={onOpenBench}
            className="holo-button flex h-8 w-8 items-center justify-center rounded-full border border-white/30 bg-white/10 p-0 text-xs text-white/95 transition hover:bg-white/20 sm:h-9 sm:w-auto sm:gap-1.5 sm:px-2.5"
            title="平台选歌 → 脚本解析 → 内联试听"
          >
            <Radio className="h-3.5 w-3.5 text-cyan-200" />
            <span className="hidden xl:inline">试听台</span>
          </button>
          <button
            onClick={onOpenScript}
            className="holo-button flex h-8 w-8 items-center justify-center rounded-full bg-white p-0 text-xs font-semibold text-[#ad101c] shadow-sm transition hover:bg-white/90 sm:h-9 sm:w-auto sm:gap-1.5 sm:px-2.5"
            title="音源中枢：导入 / 授权 / 测速"
          >
            <Code2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">音源</span>
          </button>

          {/* 用户中心面包屑 / 菜单 */}
          {user ? (
            <div ref={userMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                className="flex h-8 items-center gap-1 rounded-full border border-white/30 bg-white/15 p-1 text-xs text-white transition hover:bg-white/25 sm:h-9 sm:gap-1.5 sm:py-0.5 sm:pl-1.5 sm:pr-2.5"
                title={`已登录：${user.displayName || user.username}`}
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
              >
                {user.avatar ? (
                  /* 24px 顶栏小头像，非 LCP 元素；平台 CDN 外链直连（CommentsPanel 同取舍） */
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.avatar}
                    alt={user.displayName || user.username}
                    className="h-6 w-6 rounded-full object-cover shadow-sm ring-1 ring-white/50"
                  />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-[#ffb199] to-[var(--holo-red)] text-[11px] font-bold text-white shadow-sm ring-1 ring-white/50">
                    {(user.displayName || user.username).slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="hidden max-w-[60px] truncate font-medium sm:inline sm:max-w-[85px] lg:max-w-[110px]">
                  {user.displayName || user.username}
                </span>
                {user.isAdmin && (
                  <span className="hidden rounded bg-black/35 px-1 py-0.2 text-[9px] font-mono text-amber-200 sm:inline" title="管理员">
                    管理
                  </span>
                )}
                <ChevronDown className={`hidden h-3 w-3 text-white/70 transition-transform duration-200 sm:block ${userMenuOpen ? "rotate-180" : ""}`} />
              </button>

              {userMenuOpen && (
                <div
                  role="menu"
                  className="animate-fade-in absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-2xl border border-[var(--holo-border)] bg-[var(--holo-surface)] p-1.5 shadow-[0_12px_40px_rgba(24,28,54,0.18)]"
                >
                  {/* 用户信息卡 */}
                  <div className="flex items-center gap-2.5 rounded-xl bg-[var(--holo-surface-sunken)] p-3 text-left">
                    {user.avatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={user.avatar}
                        alt={user.displayName || user.username}
                        className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-white shadow-sm"
                      />
                    ) : (
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#ff9999] via-[var(--holo-red)] to-[#7b67ad] text-sm font-bold text-white shadow-sm ring-2 ring-white">
                        {(user.displayName || user.username).slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-[var(--holo-text-strong)]">
                        {user.displayName || user.username}
                      </p>
                      <p className="truncate font-mono text-[10px] text-[var(--holo-text-subtle)]">
                        @{user.username}
                      </p>
                      <span className={`mt-0.5 inline-block rounded px-1.5 py-0.2 text-[9px] font-medium ${
                        user.isAdmin ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200" : "bg-[var(--holo-surface-hover)] text-[var(--holo-text-muted)]"
                      }`}>
                        {user.isAdmin ? "系统管理员" : "已登录用户"}
                      </span>
                    </div>
                  </div>

                  {/* 快捷导航 */}
                  <div className="my-1 border-t border-[var(--holo-border)]" />
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onViewChange("me");
                        setUserMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--holo-text-strong)] transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"
                    >
                      <UserRound className="h-3.5 w-3.5 text-[var(--holo-text-muted)]" />
                      <span>个人中心</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onViewChange("favorites");
                        setUserMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--holo-text-strong)] transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"
                    >
                      <Heart className="h-3.5 w-3.5 text-rose-500" />
                      <span>我的收藏</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onViewChange("history");
                        setUserMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--holo-text-strong)] transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"
                    >
                      <Clock3 className="h-3.5 w-3.5 text-blue-500" />
                      <span>播放历史</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onViewChange("settings");
                        setUserMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--holo-text-strong)] transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"
                    >
                      <Settings className="h-3.5 w-3.5 text-[var(--holo-text-muted)]" />
                      <span>设置中心</span>
                    </button>
                    {user.isAdmin && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="admin-console-entry"
                        onClick={() => {
                          setUserMenuOpen(false);
                          window.location.href = "/admin";
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--holo-text-strong)] transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"
                      >
                        <Shield className="h-3.5 w-3.5 text-amber-600" />
                        <span>管理控制台</span>
                      </button>
                    )}
                  </div>

                  {/* 退出登录 */}
                  <div className="my-1 border-t border-[var(--holo-border)]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onLogout?.();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-rose-600 transition hover:bg-rose-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>退出登录</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={onOpenAuth}
              className="holo-button flex h-8 items-center gap-1 rounded-full border border-white/35 bg-white/15 px-2.5 text-xs font-medium text-white transition hover:bg-white/25 sm:h-9 sm:gap-1.5"
              title="登录或注册账号"
            >
              <UserIcon className="h-3.5 w-3.5" />
              <span>登录</span>
            </button>
          )}
        </div>
      </div>

      {/* 附加行（搜索域：平台范围标签整行） */}
      {children}

      {/* 二级导航行（对标网易云浅色子导航）：左侧子项横向平滑滚动 + 左右翻页按钮 + 右侧目录平台固定常驻 */}
      {!!subNav?.length && (
        <div className="border-t border-white/12 bg-[var(--holo-surface-blur)] shadow-[0_5px_20px_rgba(31,35,66,.06)] backdrop-blur-xl">
          <div className="mx-auto flex h-11 max-w-[1240px] items-center justify-between px-2 sm:px-4">
            {/* 左侧可滚动子导航包装容器 */}
            <div className="relative flex flex-1 min-w-0 items-center">
              {/* 向左滚动箭头 */}
              <button
                type="button"
                onClick={() => scrollSubNav(-1)}
                className="hidden sm:flex h-7 w-5 shrink-0 items-center justify-center rounded text-[var(--holo-text-subtle)] transition hover:bg-black/5 hover:text-[var(--holo-text-strong)]"
                title="向左翻页"
                aria-label="向左翻页"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              {/* 真正滚动的 tabs 容器：支持鼠标滚轮横向滑动、触控滑、按钮滑 */}
              <div
                ref={subNavScrollRef}
                onWheel={(e) => {
                  if (e.deltaY !== 0) {
                    e.currentTarget.scrollLeft += e.deltaY * 0.9;
                  }
                }}
                className="flex flex-1 min-w-0 items-center gap-1 overflow-x-auto no-scrollbar scroll-smooth py-1 px-1"
              >
                {subNav.map((item) => {
                  const active = subNavActiveId === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => onSubNav?.(item.id)}
                      className={`relative flex h-8 shrink-0 items-center rounded-lg px-2.5 text-[13px] whitespace-nowrap transition-all duration-200 hover:bg-[var(--holo-surface-hover)] ${
                        active ? "font-bold text-[var(--holo-red)] bg-[var(--holo-surface-active)] shadow-xs" : "text-[var(--holo-text-muted)] hover:text-[var(--holo-text-strong)]"
                      }`}
                    >
                      <span>{item.label}</span>
                      {active && (
                        <span className="absolute inset-x-2 bottom-0 h-[2.5px] rounded-full bg-[var(--holo-red)] shadow-[0_0_8px_currentColor]" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* 向右滚动箭头 */}
              <button
                type="button"
                onClick={() => scrollSubNav(1)}
                className="hidden sm:flex h-7 w-5 shrink-0 items-center justify-center rounded text-[var(--holo-text-subtle)] transition hover:bg-black/5 hover:text-[var(--holo-text-strong)]"
                title="向右翻页"
                aria-label="向右翻页"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* 右侧常驻固定的目录平台切换（外层固定 shrink-0，加左侧微弱分割线，永不被左侧滚动挤掉） */}
            {platform && onSelectPlatform && (
              <div className="flex shrink-0 items-center gap-1.5 border-l border-[var(--holo-border)] pl-2.5 sm:gap-2 sm:pl-3">
                <span className="hidden text-[11px] font-medium text-[var(--holo-text-subtle)] sm:inline">目录平台</span>
                <Dropdown
                  value={platform}
                  onChange={(v) => onSelectPlatform(v as PlatformId)}
                  options={PLATFORMS.map((p) => ({
                    value: p.id,
                    label: p.catalog ? p.name : `${p.name}（仅解析）`,
                    hint: sourceSupports ? (sourceSupports(p.id) ? "可解析" : "需换源") : undefined,
                  }))}
                  className="w-[125px] sm:w-[150px]"
                  dropUp={false}
                  ariaLabel="切换目录平台"
                  title={`当前目录平台：${activePlatform?.name ?? platform}`}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
