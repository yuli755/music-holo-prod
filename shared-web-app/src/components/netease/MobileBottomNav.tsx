"use client";

/**
 * 移动端底部导航（手机断点常驻，4 格）
 * ------------------------------------------------------------------
 * 位置分配（与顶栏分工明确，避免两处重复入口）：
 *   顶栏（手机）：Logo + 常驻搜索框 + 试听台/音源/用户（纯图标行）
 *   底部（手机）：发现 / 音乐库 / 我的 / 设置
 *
 * 设计取舍：
 *  1. 顶部导航的「发现音乐 / 音乐库 / 个人中心 / 设置中心」四个文字条目在手机端
 *     整体移除（它们会在 52px 行高里把搜索框挤没），改由本导航承接这四个目的地。
 *  2. 不再占用「搜索」导航位 —— 搜索已由顶栏常驻搜索框承担。
 *  3. 「我的」与「设置」换了与语义相符的图标：
 *       我的 → UserRound（原先是收藏的 Heart，与「收藏」概念撞车）
 *       设置 → Settings（齿轮，原先的 Sliders 更像"参数调节"）
 *  4. 收藏在四格方案里不再是独立入口，其数据可从「我的」进入（我的收藏页签）。
 */

import React from "react";
import { Compass, Library, UserRound, Settings } from "lucide-react";
import type { ViewKey } from "@/lib/constants";

interface MobileBottomNavProps {
  currentView: ViewKey;
  onSelectView: (view: ViewKey) => void;
}

export default function MobileBottomNav({
  currentView,
  onSelectView,
}: MobileBottomNavProps) {
  /**
   * ★ 这里刻意**不放数字角标** ★
   *
   * 早期版本在「我的」上挂过「收藏数+足迹数」，被用户合理质疑。
   * 角标的通用语义是「有待处理/未读事项」，点掉后就该消失；
   * 而收藏数、足迹数是只增不减的存量统计——挂上来只会造成
   * 「我有 137 条没处理？」的错觉，且永远消不掉。
   * 这类数字该待在「我的」页面内部（那里已经在页签上展示了），
   * 不该侵占导航的注意力位。
   */
  const tabs = [
    { id: "discover" as ViewKey, label: "发现", icon: Compass },
    { id: "library" as ViewKey, label: "音乐库", icon: Library },
    { id: "me" as ViewKey, label: "我的", icon: UserRound },
    { id: "settings" as ViewKey, label: "设置", icon: Settings },
  ];

  /** 当前激活项：收藏/历史是「我的」下的页签，进入时「我的」一格应保持高亮 */
  const activeId: ViewKey =
    currentView === "favorites" || currentView === "history" ? "me" : currentView;

  return (
    <nav
      /* 高度契约：内容区固定 3.5rem，安全区由内边距承接；
         播放条用 bottom: var(--holo-mobile-nav-h) 对齐，两者永不重叠 */
      className="fixed bottom-0 left-0 right-0 z-40 flex flex-col border-t border-[#e8eaef] bg-white/95 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] backdrop-blur-xl sm:hidden"
      style={{ ["--holo-mobile-nav-h" as string]: "calc(3.5rem + env(safe-area-inset-bottom))" }}
      aria-label="移动端底部导航"
    >
      <div className="flex h-14 items-center justify-around px-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeId === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onSelectView(tab.id)}
              title={tab.label}
              aria-label={tab.label}
              aria-current={active ? "page" : undefined}
              className={`relative flex h-full flex-1 items-center justify-center transition-all duration-200 ${
                active ? "text-[var(--holo-red)]" : "text-[#7a7e93]"
              }`}
            >
              {/* 图标优先：手机屏幕寸土寸金，用底色胶囊表达选中态，不再堆文字 */}
              <span
                className={`relative flex h-8 w-12 items-center justify-center rounded-full transition-all duration-200 ${
                  active ? "bg-[color-mix(in_srgb,var(--holo-red)_12%,white)] scale-105" : ""
                }`}
              >
                <Icon className={`h-[22px] w-[22px] ${active ? "stroke-[2.4]" : "stroke-[1.8]"}`} />
              </span>
              {/* 选中态提示点：比文字更省空间，也不损失可读性 */}
              <span
                className={`absolute bottom-1 h-1 w-1 rounded-full transition-all duration-200 ${
                  active ? "bg-[var(--holo-red)] opacity-100" : "opacity-0"
                }`}
              />
            </button>
          );
        })}
      </div>
      {/* iOS 手势条安全区：只留白，不放任何可点击元素，避免与系统手势冲突 */}
      <div className="h-[env(safe-area-inset-bottom)]" aria-hidden="true" />
    </nav>
  );
}
