import type { RawPlatformTrack } from "@/types/music";
// 带 .ts 后缀：本模块会被测试直接以 ESM 加载（node --experimental-strip-types）
import { trackKey } from "./platforms.ts";

/**
 * 队列去重：同一 (平台, 原生 ID) 只保留首次出现的曲目。
 *
 * 为什么按 platformId+id 而不是按歌名：
 *   同名不同版本（live / remix）是合法曲目，必须保留；
 *   而同一平台上同一首重复入队才是需要清理的噪音。
 * 跨平台同名歌同样保留——音源切换是产品能力，不是重复。
 */
export function dedupeQueue<T extends Pick<RawPlatformTrack, "platformId" | "id">>(
  list: T[]
): { list: T[]; removed: number } {
  const seen = new Set<string>();
  const next = list.filter((t) => {
    const key = trackKey(t.platformId, t.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { list: next, removed: list.length - next.length };
}
