/**
 * Next.js 服务端启动钩子（容器启动时执行一次）
 * ------------------------------------------------------------------
 * 作用：让「初始化管理员账号」在服务真正开始对外提供服务前就完成，
 *       而不是等第一个用户点登录时才懒加载初始化。
 *
 * 注意：
 *   - next build 阶段也会加载本文件，此时必须跳过，避免构建机连不上数据库；
 *   - 初始化失败不会阻塞服务启动（seedAdmin 内部已捕获并支持重试），
 *     因为 /api/auth 的 GET / POST 仍有兜底调用。
 */
export async function register(): Promise<void> {
  // 仅在 Node.js 服务端运行时执行（跳过 edge runtime）
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // 跳过构建阶段（此时数据库通常不可达，且不需要写数据）
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  // 0) 出网通道看门狗：宿主机中继挂了自动退回直连，恢复后自动接回。
  //    放在最前面：它只是起一个定时器，零副作用，越早生效越好。
  try {
    const { startEgressGuard } = await import("@/lib/egressGuard");
    startEgressGuard();
  } catch (e) {
    console.warn(
      "[Bootstrap] 出网看门狗启动失败（不影响服务）：",
      e instanceof Error ? e.message : String(e)
    );
  }

  try {
    // 审计日志生命周期：启动时清理一次，之后每 24 小时执行一次；失败不影响服务。
    const { purgeExpiredAuditLogs } = await import("@/lib/adminUsers");
    void purgeExpiredAuditLogs().catch((error) => console.warn("[Audit] 启动清理失败：", error instanceof Error ? error.message : String(error)));
    setInterval(() => void purgeExpiredAuditLogs().catch((error) => console.warn("[Audit] 定时清理失败：", error instanceof Error ? error.message : String(error))), 24 * 60 * 60 * 1000).unref?.();
  } catch (error) {
    console.warn("[Audit] 自动清理初始化失败（不影响服务）：", error instanceof Error ? error.message : String(error));
  }

  try {
    // 1) 先把表结构补齐（空库自动建表 / 旧库自动补 avatar 等新列）
    const { ensureSchemaReady } = await import("@/lib/ensureSchema");
    await ensureSchemaReady();

    // 2) 再初始化超级管理员账号
    const { seedAdminUserIfConfigured } = await import("@/lib/seedAdmin");
    await seedAdminUserIfConfigured();
  } catch (e) {
    console.warn(
      "[Bootstrap] 启动期数据库自检/管理员初始化跳过：",
      e instanceof Error ? e.message : String(e)
    );
  }
}
