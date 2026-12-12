import { beforeEach, describe, expect, it } from 'vitest';
import { checkRateLimit, resetRateLimiter } from '../server/limiter.ts';

const MINUTE = 60 * 1000;
const T0 = 1_700_000_000_000;

beforeEach(() => {
  resetRateLimiter();
});

describe('限流', () => {
  it('窗口内允许的次数用完后被拦下，并告诉对方还要等多久', () => {
    const limits = { short: 2, long: 10 };
    expect(checkRateLimit('a', limits, T0).ok).toBe(true);
    expect(checkRateLimit('a', limits, T0 + 1000).ok).toBe(true);

    const blocked = checkRateLimit('a', limits, T0 + 2000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBe(10 * MINUTE - 2000);
  });

  it('别的来源不受影响', () => {
    const limits = { short: 1, long: 10 };
    expect(checkRateLimit('a', limits, T0).ok).toBe(true);
    expect(checkRateLimit('a', limits, T0 + 1).ok).toBe(false);
    expect(checkRateLimit('b', limits, T0 + 2).ok).toBe(true);
  });

  it('过了 10 分钟，短窗口重新计数', () => {
    const limits = { short: 1, long: 10 };
    checkRateLimit('a', limits, T0);
    expect(checkRateLimit('a', limits, T0 + 10 * MINUTE + 1).ok).toBe(true);
  });

  it('一天的上限单独算，不会因为过了 10 分钟就放开', () => {
    const limits = { short: 100, long: 2 };
    checkRateLimit('a', limits, T0);
    checkRateLimit('a', limits, T0 + 1000);

    const blocked = checkRateLimit('a', limits, T0 + 11 * MINUTE);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBe(24 * 60 * MINUTE - 11 * MINUTE);
  });

  it('过了 24 小时全部重来', () => {
    const limits = { short: 1, long: 1 };
    checkRateLimit('a', limits, T0);
    expect(checkRateLimit('a', limits, T0 + 24 * 60 * MINUTE + 1).ok).toBe(true);
  });
});
