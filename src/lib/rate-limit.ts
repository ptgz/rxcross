export interface RateLimitOptions {
  /** Maximum number of requests allowed per window. */
  limit: number;
  /** Fixed window duration in milliseconds. */
  windowMs: number;
  /** Maximum number of distinct keys retained in memory per limiter instance. */
  maxEntries?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const DEFAULT_MAX_ENTRIES = 5_000;

/**
 * Safely extracts the client IP from standard proxy headers.
 * Prefers Vercel's platform-set `x-real-ip`, falls back to the rightmost
 * non-empty proxy-appended entry in `x-forwarded-for`, and finally `"unknown"`.
 */
export function getClientIp(source: Headers | { headers: Headers }): string {
  const headers = source instanceof Headers ? source : source.headers;

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const entries = forwardedFor
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    const rightmostIp = entries.at(-1);
    if (rightmostIp) {
      return rightmostIp;
    }
  }

  return "unknown";
}

/**
 * Creates a lightweight, zero-dependency in-memory fixed-window rate limiter.
 * Best-effort per server instance with lazy expiration pruning and bounded memory.
 */
export function createRateLimiter(options: RateLimitOptions) {
  const { limit, windowMs, maxEntries = DEFAULT_MAX_ENTRIES } = options;
  const store = new Map<string, RateLimitEntry>();
  let lastPrunedAt = 0;

  function pruneExpired(now: number): void {
    for (const [key, entry] of store) {
      if (entry.resetAt <= now) {
        store.delete(key);
      }
    }
    lastPrunedAt = now;
  }

  function check(key: string, now: number = Date.now()): RateLimitResult {
    // Lazily prune expired entries when the window has elapsed or store reaches capacity
    if (store.size >= maxEntries || (store.size > 0 && now - lastPrunedAt >= windowMs)) {
      pruneExpired(now);
    }

    const existing = store.get(key);

    if (!existing || existing.resetAt <= now) {
      // Enforce hard cap if still full after pruning expired entries
      if (store.size >= maxEntries && !store.has(key)) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }

      store.set(key, {
        count: 1,
        resetAt: now + windowMs,
      });

      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        retryAfterSeconds: 0,
      };
    }

    if (existing.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, limit - existing.count),
      retryAfterSeconds: 0,
    };
  }

  function reset(): void {
    store.clear();
    lastPrunedAt = 0;
  }

  return { check, reset };
}
