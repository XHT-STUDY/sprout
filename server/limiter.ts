/**
 * 按来源 IP 做的简易限流。计数放在实例内存里，实例重启或多实例时只是尽力而为；
 * 真正的硬上限是模型账户只靠免费额度运行（百炼已开「用完即停」）。
 */
const SHORT_WINDOW_MS = 10 * 60 * 1000;
const LONG_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_TRACKED_IPS = 5000;

export interface RateLimits {
  /** 每 10 分钟最多几次 */
  short: number;
  /** 每天最多几次 */
  long: number;
}

// 一次完整生成大约 3–6 次请求，所以 10 分钟够连着做七八个应用
export const DEFAULT_RATE_LIMITS: RateLimits = { short: 40, long: 200 };

interface Bucket {
  count: number;
  startedAt: number;
}

interface Entry {
  short: Bucket;
  long: Bucket;
}

const entries = new Map<string, Entry>();

export interface RateLimitResult {
  ok: boolean;
  /** 被限流时，距离可以再次请求还有多少毫秒 */
  retryAfterMs: number;
}

export function resetRateLimiter(): void {
  entries.clear();
}

export function checkRateLimit(key: string, limits: RateLimits = DEFAULT_RATE_LIMITS, now: number = Date.now()): RateLimitResult {
  let entry = entries.get(key);
  if (!entry || now - entry.long.startedAt > LONG_WINDOW_MS) {
    entry = { short: { count: 0, startedAt: now }, long: { count: 0, startedAt: now } };
    entries.set(key, entry);
  } else if (now - entry.short.startedAt > SHORT_WINDOW_MS) {
    entry.short = { count: 0, startedAt: now };
  }

  if (entries.size > MAX_TRACKED_IPS) {
    for (const [ip, value] of entries) {
      if (now - value.long.startedAt > LONG_WINDOW_MS) entries.delete(ip);
    }
  }

  if (entry.long.count >= limits.long) {
    return { ok: false, retryAfterMs: entry.long.startedAt + LONG_WINDOW_MS - now };
  }
  if (entry.short.count >= limits.short) {
    return { ok: false, retryAfterMs: entry.short.startedAt + SHORT_WINDOW_MS - now };
  }

  entry.short.count += 1;
  entry.long.count += 1;
  return { ok: true, retryAfterMs: 0 };
}
