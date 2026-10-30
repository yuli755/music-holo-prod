import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { customSources } from "@/db/schema";
import { BUILTIN_LX_SOURCE_CODE, BUILTIN_LX_SOURCE_NAME } from "./defaultScripts";

export interface ResolvedSourceCode {
  id: number | null;
  name: string;
  code: string;
  enabled?: boolean;
  isBuiltin?: boolean;
  supportedPlatforms?: string[];
}

function rowToSource(row: typeof customSources.$inferSelect): ResolvedSourceCode {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    enabled: row.enabled,
    isBuiltin: row.isBuiltin,
    supportedPlatforms: row.supportedPlatforms ?? [],
  };
}

/** 按 sourceId 取脚本；失效则取当前启用的脚本；都没有则回退内置源 */
export async function getSourceForRequest(sourceId?: number | null): Promise<ResolvedSourceCode> {
  if (sourceId) {
    const [row] = await db.select().from(customSources).where(eq(customSources.id, sourceId)).limit(1);
    if (row) return rowToSource(row);
  }
  const [active] = await db
    .select()
    .from(customSources)
    .where(eq(customSources.enabled, true))
    .orderBy(desc(customSources.updatedAt))
    .limit(1);
  if (active) return rowToSource(active);
  return {
    id: null,
    name: BUILTIN_LX_SOURCE_NAME,
    code: BUILTIN_LX_SOURCE_CODE,
    enabled: true,
    isBuiltin: true,
    supportedPlatforms: ["netease"],
  };
}

/**
 * 解析候选链：
 * - sourceId > 0：用户明确授权，只返回该源
 * - auto=true：当前生效源优先，随后其他声明支持该平台的用户源，内置源最后
 * - auto=false：只返回当前生效源
 */
export async function getCandidateSources(options: {
  platform: string;
  sourceId?: number | null;
  auto?: boolean;
}): Promise<ResolvedSourceCode[]> {
  const { platform, sourceId, auto = false } = options;
  if (sourceId) {
    const [row] = await db.select().from(customSources).where(eq(customSources.id, sourceId)).limit(1);
    return row ? [rowToSource(row)] : [];
  }
  if (!auto) return [await getSourceForRequest(null)];

  const rows = await db
    .select()
    .from(customSources)
    .orderBy(desc(customSources.enabled), asc(customSources.isBuiltin), desc(customSources.updatedAt));

  const matching = rows.filter((row) => (row.supportedPlatforms ?? []).includes(platform));
  // 网易云：内置源已实现「官方 + 星海 + GD」并发竞速，优先可显著降低首播延迟；
  // 其他平台仍保持当前授权源优先。
  if (platform === "netease") {
    matching.sort((a, b) => Number(b.isBuiltin) - Number(a.isBuiltin) || Number(b.enabled) - Number(a.enabled));
  }
  const candidates = matching.map(rowToSource);

  // 数据库尚未创建内置源时，仍为网易云补充稳定兜底
  if (platform === "netease" && !candidates.some((s) => s.isBuiltin)) {
    candidates.push({
      id: null,
      name: BUILTIN_LX_SOURCE_NAME,
      code: BUILTIN_LX_SOURCE_CODE,
      enabled: false,
      isBuiltin: true,
      supportedPlatforms: ["netease"],
    });
  }
  return candidates;
}
