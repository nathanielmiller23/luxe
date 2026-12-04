/**
 * A plain token-bucket, pure and Cloudflare-independent. `RoomDurableObject`
 * owns one bucket per connection and calls `tryConsume` on every inbound
 * `send`.
 */

export interface TokenBucket {
  readonly tokens: number;
  readonly lastRefillAt: number;
}

export interface TokenBucketConfig {
  /** Maximum tokens the bucket can hold (the burst size). */
  readonly capacity: number;
  /** Tokens added per millisecond. */
  readonly refillPerMs: number;
}

/** A reasonable default: 5 messages/second sustained, bursts up to 10. */
export const DEFAULT_RATE_LIMIT_CONFIG: TokenBucketConfig = {
  capacity: 10,
  refillPerMs: 5 / 1000,
};

export function createTokenBucket(now: number, config: TokenBucketConfig = DEFAULT_RATE_LIMIT_CONFIG): TokenBucket {
  return { tokens: config.capacity, lastRefillAt: now };
}

export interface TryConsumeResult {
  readonly allowed: boolean;
  readonly bucket: TokenBucket;
}

/**
 * Attempts to consume one token at time `now`. Refills based on elapsed
 * time since the bucket's last refill, capped at `capacity`. Returns the
 * updated bucket either way — callers always persist the returned bucket,
 * even on rejection, so the refill clock keeps advancing.
 */
export function tryConsume(
  bucket: TokenBucket,
  now: number,
  config: TokenBucketConfig = DEFAULT_RATE_LIMIT_CONFIG,
): TryConsumeResult {
  const elapsedMs = Math.max(0, now - bucket.lastRefillAt);
  const refilled = Math.min(config.capacity, bucket.tokens + elapsedMs * config.refillPerMs);

  if (refilled < 1) {
    return { allowed: false, bucket: { tokens: refilled, lastRefillAt: now } };
  }

  return { allowed: true, bucket: { tokens: refilled - 1, lastRefillAt: now } };
}
