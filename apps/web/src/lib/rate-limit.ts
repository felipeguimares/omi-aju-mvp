/**
 * Token-bucket rate limiter, in memory.
 *
 * TODO(F0): migrate to Upstash for distributed rate-limit. The in-memory
 * map is fine for the MVP single-instance deployment, but won't survive
 * horizontal scaling (each instance has its own bucket).
 */

export interface RateLimitConfig {
  /** Bucket capacity = max burst. */
  capacity: number;
  /** Tokens refilled per millisecond. */
  refillPerMs: number;
}

interface Bucket {
  tokens: number;
  lastRefill: number;
}

export class TokenBucketLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly capacity: number;
  private readonly refillPerMs: number;

  constructor(cfg: RateLimitConfig) {
    this.capacity = cfg.capacity;
    this.refillPerMs = cfg.refillPerMs;
  }

  /** Returns true when the request is allowed. */
  take(key: string, now = Date.now()): boolean {
    const bucket = this.buckets.get(key) ?? { tokens: this.capacity, lastRefill: now };
    const elapsed = now - bucket.lastRefill;
    const refilled = Math.min(this.capacity, bucket.tokens + elapsed * this.refillPerMs);

    if (refilled < 1) {
      bucket.tokens = refilled;
      bucket.lastRefill = now;
      this.buckets.set(key, bucket);
      return false;
    }
    bucket.tokens = refilled - 1;
    bucket.lastRefill = now;
    this.buckets.set(key, bucket);
    return true;
  }
}

/** 60 req/min/IP for the geocode endpoint. */
export const geocodeRateLimiter = new TokenBucketLimiter({
  capacity: 60,
  refillPerMs: 60 / 60_000, // 1 token/sec
});
