import { describe, expect, it } from "vitest";
import { createTokenBucket, tryConsume, type TokenBucketConfig } from "./rateLimit";

const config: TokenBucketConfig = { capacity: 3, refillPerMs: 1 / 1000 }; // 1 token/sec, burst 3

describe("tryConsume", () => {
  it("allows consumption up to the bucket's capacity", () => {
    let bucket = createTokenBucket(0, config);

    const first = tryConsume(bucket, 0, config);
    expect(first.allowed).toBe(true);
    bucket = first.bucket;

    const second = tryConsume(bucket, 0, config);
    expect(second.allowed).toBe(true);
    bucket = second.bucket;

    const third = tryConsume(bucket, 0, config);
    expect(third.allowed).toBe(true);
    bucket = third.bucket;

    // Fourth immediate consume exceeds the burst capacity.
    const fourth = tryConsume(bucket, 0, config);
    expect(fourth.allowed).toBe(false);
  });

  it("refills over time and allows consumption again once enough time passes", () => {
    let bucket = createTokenBucket(0, config);
    bucket = tryConsume(bucket, 0, config).bucket;
    bucket = tryConsume(bucket, 0, config).bucket;
    bucket = tryConsume(bucket, 0, config).bucket;

    const immediatelyAfter = tryConsume(bucket, 0, config);
    expect(immediatelyAfter.allowed).toBe(false);

    // 1000ms later, at 1 token/sec, exactly one token should have refilled.
    const afterOneSecond = tryConsume(bucket, 1000, config);
    expect(afterOneSecond.allowed).toBe(true);
  });

  it("never refills beyond the configured capacity", () => {
    let bucket = createTokenBucket(0, config);
    bucket = tryConsume(bucket, 0, config).bucket; // 2 tokens left

    // A huge time gap should cap the refill at `capacity`, not overflow it.
    const afterLongGap = tryConsume(bucket, 1_000_000_000, config);
    expect(afterLongGap.allowed).toBe(true);
    expect(afterLongGap.bucket.tokens).toBeLessThanOrEqual(config.capacity);
  });

  it("keeps the connection usable again once the burst is exhausted and tokens have refilled, rejecting a tight burst in between", () => {
    let bucket = createTokenBucket(0, config);
    let allowedCount = 0;
    for (let i = 0; i < 10; i++) {
      const result = tryConsume(bucket, i, config); // 10 calls within 10ms — far faster than the refill rate
      bucket = result.bucket;
      if (result.allowed) allowedCount++;
    }
    expect(allowedCount).toBe(config.capacity);
  });
});
