const JSON_HEADERS = { "Content-Type": "application/json" };

/**
 * 带超时与安全 JSON 解析的 POST 请求。
 * 优雅处理网关超时、上游缓慢及 HTML 错误页，避免出现 "Unexpected token '<', '<!doctype'..." 等未捕获异常。
 */
export async function safeJsonFetch(url: string, payload: unknown, timeoutMs = 25000, extraHeaders?: Record<string, string>): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { ...JSON_HEADERS, ...(extraHeaders ?? {}) },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      const looksHtml = /^\s*<!doctype html|^\s*<html/i.test(text);
      if (res.status === 504 || res.status === 502) {
        throw new Error(
          `音源上游网关超时（HTTP ${res.status}）。建议：当前自定义音源服务器可能不可达，可在音源中枢切换为其他音源`
        );
      }
      if (looksHtml) {
        throw new Error("解析服务返回了 HTML 错误页面，可能接口不可用或被防火墙拦截");
      }
      throw new Error(`服务返回非 JSON 响应（HTTP ${res.status}）：${text.slice(0, 100)}`);
    }
  } catch (e: any) {
    if (e?.name === "AbortError") {
      throw new Error(
        `解析请求超时（${Math.round(timeoutMs / 1000)}s，音源上游响应过慢）。建议在右下角音源中枢切换到其他音源`
      );
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function safeJsonGet(url: string, timeoutMs = 15000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      const looksHtml = /^\s*<!doctype html|^\s*<html/i.test(text);
      if (looksHtml || !res.ok) {
        throw new Error(`网络请求异常（HTTP ${res.status}）`);
      }
      throw new Error("服务返回了非 JSON 格式响应");
    }
  } catch (e: any) {
    if (e?.name === "AbortError") {
      throw new Error(`请求超时（${Math.round(timeoutMs / 1000)}s）`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
