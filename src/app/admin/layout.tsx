import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdminSessionUser } from "@/lib/adminGuard";
import { ensureSchemaReady } from "@/lib/ensureSchema";

/**
 * 管理控制台布局（服务端路由级守卫）
 * ------------------------------------------------------------------
 * 非管理员会话在这里直接跳回主站——不依赖前端隐藏按钮，URL 直达同样受控。
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await ensureSchemaReady();
  const admin = await getAdminSessionUser();
  // 不把未授权访问重定向到主站：返回 404，避免暴露后台路由存在性并阻止任何后台壳渲染。
  if (!admin) notFound();

  return (
    <div className="min-h-screen bg-[var(--holo-surface-hover)] text-[var(--holo-text-strong)]">
      <header className="sticky top-0 z-30 border-b border-[var(--holo-border)] bg-[var(--holo-surface-blur)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--holo-red)]/12 text-sm font-black text-[var(--holo-red)]">
              ⚙
            </span>
            <div>
              <h1 className="text-sm font-black tracking-tight">Music Holo 管理控制台</h1>
              <p className="text-[10px] text-[var(--holo-text-subtle)]">用户 · 权限 · 账号状态 · 操作审计</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-[var(--holo-tint-9)] px-2.5 py-1 text-[10px] font-semibold text-[var(--holo-red)]">
              @{admin.username}
            </span>
            <Link
              href="/"
              className="rounded-lg border border-[var(--holo-border)] bg-[var(--holo-surface)] px-3 py-1.5 text-[11px] font-semibold text-[var(--holo-text-muted)] transition hover:border-[var(--holo-red)] hover:text-[var(--holo-red)]"
            >
              返回主站
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1240px] flex-col gap-4 px-4 py-5 lg:flex-row">
        <aside className="w-full shrink-0 lg:w-[176px]">
          <nav className="holo-card rounded-2xl p-2" aria-label="控制台模块">
            <Link
              href="/admin"
              className="flex items-center gap-2 rounded-xl px-3 py-2 text-[12px] font-semibold text-[var(--holo-text-strong)] transition hover:bg-[var(--holo-surface-hover)]"
            >
              <span className="text-[var(--holo-red)]">◎</span>用户管理
            </Link>
            <Link
              href="/admin/audit"
              className="flex items-center gap-2 rounded-xl px-3 py-2 text-[12px] font-semibold text-[var(--holo-text-muted)] transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"
            >
              <span className="text-[var(--holo-red)]">◷</span>操作审计
            </Link>
            <Link
              href="/admin/system"
              className="flex items-center gap-2 rounded-xl px-3 py-2 text-[12px] font-semibold text-[var(--holo-text-muted)] transition hover:bg-[var(--holo-surface-hover)] hover:text-[var(--holo-text-strong)]"
            >
              <span className="text-[var(--holo-red)]">▣</span>系统面板
            </Link>
          </nav>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
