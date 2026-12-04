import { describe, expect, it } from "vitest";
import { hashPassword, PBKDF2_ITERATIONS, verifyPassword } from "./passwords";

describe("room passwords", () => {
  it("verifies the right password and rejects others", async () => {
    const record = await hashPassword("correct horse battery");
    expect(await verifyPassword("correct horse battery", record)).toBe(true);
    for (const wrong of ["correct horse batter", "Correct horse battery", "", "correct horse battery "]) {
      expect(await verifyPassword(wrong, record)).toBe(false);
    }
  });

  it("stores no plaintext, uses a fresh salt per hash, and records its parameters", async () => {
    const a = await hashPassword("same password");
    const b = await hashPassword("same password");
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
    expect(JSON.stringify(a)).not.toContain("same password");
    expect(a).toMatchObject({ alg: "pbkdf2-sha256", iterations: PBKDF2_ITERATIONS });
    expect(atob(a.salt)).toHaveLength(16);
    expect(atob(a.hash)).toHaveLength(32);
  });

  it("never exceeds the Workers runtime cap of 100,000 iterations", () => {
    expect(PBKDF2_ITERATIONS).toBeLessThanOrEqual(100_000);
  });

  it("verifies with the iteration count stored in the record", async () => {
    const record = await hashPassword("low cost for the test", 1000);
    expect(record.iterations).toBe(1000);
    expect(await verifyPassword("low cost for the test", record)).toBe(true);
  });

  it("rejects a record with an unknown algorithm", async () => {
    const record = await hashPassword("x".repeat(8), 1000);
    expect(await verifyPassword("x".repeat(8), { ...record, alg: "md5" as never })).toBe(false);
  });
});
