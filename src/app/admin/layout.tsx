import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
// 管理控制台仅属于 Web 服务端，不参与 Android APK 的静态导出：
// 这两条静态引用会在导出期拖入 src/db（import 时抛出缺少 DATABASE_URL），
// 因此这里改为运行时动态导入，静态导出模式下直接 notFound() 跳出。
type AdminGuard = typeof import("@/lib/adminGuard");
type EnsureSchema = typeof import("@/lib/ensureSchema");

/**
 * 管理控制台布局（服务端路由级守卫）
 * ------------------------------------------------------------------
 * 非管理员会话在这里直接跳回主站——不依赖前端隐藏按钮，URL 直达同样受控。
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  // Android APK 静态导出（NEXT_OUTPUT_EXPORT=1）不包含后台控制台：
  // cookies()/服务端鉴权无法静态化，也不应该打进 App。导出阶段直接 404。
  if (process.env.NEXT_OUTPUT_EXPORT === "1") notFound();
  const [{ ensureSchemaReady }, { getAdminSessionUser }] = await Promise.all(
    [import("@/lib/ensureSchema"), import("@/lib/adminGuard")] as [Promise<EnsureSchema>, Promise<AdminGuard>],
  );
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
