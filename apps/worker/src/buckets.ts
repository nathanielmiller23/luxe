/** In-memory token buckets keyed by string (IP, client id), bounded as an LRU. */
import { createTokenBucket, tryConsume, type TokenBucket, type TokenBucketConfig } from "@luxe/protocol";

export class BucketMap {
  private readonly map = new Map<string, TokenBucket>();
  constructor(
    private readonly max: number,
    private readonly config: TokenBucketConfig,
  ) {}

  /** Consumes one unit for `key` and says whether it was available. */
  consume(key: string, now: number): boolean {
    const r = tryConsume(this.map.get(key) ?? createTokenBucket(now, this.config), now, this.config);
    this.set(key, r.bucket);
    return r.allowed;
  }

  /** Whether `key` has at least one unit, without consuming it. */
  has(key: string, now: number): boolean {
    const b = this.map.get(key);
    if (!b) return true;
    return Math.min(this.config.capacity, b.tokens + Math.max(0, now - b.lastRefillAt) * this.config.refillPerMs) >= 1;
  }

  get(key: string): TokenBucket | undefined {
    return this.map.get(key);
  }

  set(key: string, bucket: TokenBucket): void {
    this.map.delete(key);
    this.map.set(key, bucket);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
}
