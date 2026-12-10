/** Read the admin API envelope without exposing empty/HTML response parse errors. */
export async function readAdminResponse<T>(response: Response, message: string): Promise<T> {
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const result = body as { success?: unknown; data?: unknown; error?: unknown };
    if (response.ok && result.success === true && result.data != null) {
      return result.data as T;
    }
    if (typeof result.error === "string" && result.error.trim()) {
      throw new Error(result.error);
    }
  }
  throw new Error(`${message}（HTTP ${response.status}）`);
}
