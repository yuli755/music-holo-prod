/**
 * 进程内滑动窗口限流（单实例足够；多实例部署时换 Redis）。
 * 返回 ok=false 时附带建议的 Retry-After 秒数。
 */
const buckets = new Map<string, number[]>();

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  /** false = 只查询是否超限，不占用额度（登录预检用：成功登录不计入失败配额） */
  record = true
): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  const arr = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    if (record) buckets.set(key, arr);
    return { ok: false, retryAfter: Math.max(1, Math.ceil((windowMs - (now - arr[0])) / 1000)) };
  }
  if (!record) return { ok: true, retryAfter: 0 };
  arr.push(now);
  buckets.set(key, arr);
  // 防 Map 无限膨胀：清理完全过期的桶
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) {
      if (!v.length || now - v[v.length - 1] > windowMs) buckets.delete(k);
    }
  }
  return { ok: true, retryAfter: 0 };
}

/** 从代理头/回退值提取客户端标识 */
export function clientKeyOf(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return request.headers.get("x-real-ip")?.trim() || "local";
}
