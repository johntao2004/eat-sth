const DEFAULT_BASE_URL = "https://api.deepseek.com";
const DEFAULT_MODEL = "deepseek-chat";

export type DeepSeekConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
};

export function getDeepSeekConfig(): DeepSeekConfig {
  return {
    apiKey: process.env.DEEPSEEK_API_KEY?.trim() ?? "",
    baseUrl: (process.env.DEEPSEEK_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    model: process.env.DEEPSEEK_MODEL?.trim() || DEFAULT_MODEL,
  };
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  maxEntries?: number;
}): (key: string) => boolean {
  const { windowMs, maxRequests, maxEntries = 500 } = options;
  const store = new Map<string, number[]>();

  return (key: string): boolean => {
    const now = Date.now();
    const timestamps = (store.get(key) ?? []).filter((time) => now - time < windowMs);
    if (timestamps.length >= maxRequests) {
      store.set(key, timestamps);
      return true;
    }
    timestamps.push(now);
    store.set(key, timestamps);
    if (store.size > maxEntries) {
      for (const [entryKey, list] of store) {
        const fresh = list.filter((time) => now - time < windowMs);
        if (fresh.length === 0) store.delete(entryKey);
        else store.set(entryKey, fresh);
      }
    }
    return false;
  };
}

export function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  try {
    const parsed: unknown = JSON.parse(withoutFence);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      const parsed: unknown = JSON.parse(withoutFence.slice(start, end + 1));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
}
