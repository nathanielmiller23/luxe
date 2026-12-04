import { describe, expect, it } from "vitest";
import { issueJoinToken, verifyJoinToken } from "./tokens";

const SECRET = "test-secret";

describe("issueJoinToken / verifyJoinToken", () => {
  it("accepts a token with matching claims and a valid signature", async () => {
    const token = await issueJoinToken(SECRET, { roomId: "velvet-lobby", clientId: "client-a", issuedAt: Date.now() });
    const ok = await verifyJoinToken(SECRET, token, { roomId: "velvet-lobby", clientId: "client-a" });
    expect(ok).toBe(true);
  });

  it("rejects a token verified against the wrong room", async () => {
    const token = await issueJoinToken(SECRET, { roomId: "velvet-lobby", clientId: "client-a", issuedAt: Date.now() });
    const ok = await verifyJoinToken(SECRET, token, { roomId: "northbound", clientId: "client-a" });
    expect(ok).toBe(false);
  });

  it("rejects a token verified against the wrong clientId", async () => {
    const token = await issueJoinToken(SECRET, { roomId: "velvet-lobby", clientId: "client-a", issuedAt: Date.now() });
    const ok = await verifyJoinToken(SECRET, token, { roomId: "velvet-lobby", clientId: "client-b" });
    expect(ok).toBe(false);
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await issueJoinToken("other-secret", { roomId: "velvet-lobby", clientId: "client-a", issuedAt: Date.now() });
    const ok = await verifyJoinToken(SECRET, token, { roomId: "velvet-lobby", clientId: "client-a" });
    expect(ok).toBe(false);
  });

  it("rejects a tampered payload even if the original signature is reused", async () => {
    const token = await issueJoinToken(SECRET, { roomId: "velvet-lobby", clientId: "client-a", issuedAt: Date.now() });
    const [, signature] = token.split(".");
    const forgedPayload = btoa(JSON.stringify({ roomId: "velvet-lobby", clientId: "attacker", issuedAt: Date.now() }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const forged = `${forgedPayload}.${signature}`;
    const ok = await verifyJoinToken(SECRET, forged, { roomId: "velvet-lobby", clientId: "attacker" });
    expect(ok).toBe(false);
  });

  it("rejects malformed tokens", async () => {
    expect(await verifyJoinToken(SECRET, "not-a-token", { roomId: "velvet-lobby", clientId: "client-a" })).toBe(false);
    expect(await verifyJoinToken(SECRET, "", { roomId: "velvet-lobby", clientId: "client-a" })).toBe(false);
    expect(await verifyJoinToken(SECRET, "a.b.c", { roomId: "velvet-lobby", clientId: "client-a" })).toBe(false);
  });

  it("rejects a token older than maxAgeMs", async () => {
    const issuedAt = 1_000_000;
    const token = await issueJoinToken(SECRET, { roomId: "velvet-lobby", clientId: "client-a", issuedAt });
    const ok = await verifyJoinToken(
      SECRET,
      token,
      { roomId: "velvet-lobby", clientId: "client-a" },
      { now: issuedAt + 1000, maxAgeMs: 500 },
    );
    expect(ok).toBe(false);
  });

  it("rejects a token claiming to be issued in the future beyond clock-skew tolerance", async () => {
    const now = 1_000_000;
    const token = await issueJoinToken(SECRET, { roomId: "velvet-lobby", clientId: "client-a", issuedAt: now + 10 * 60 * 1000 });
    const ok = await verifyJoinToken(SECRET, token, { roomId: "velvet-lobby", clientId: "client-a" }, { now });
    expect(ok).toBe(false);
  });

  it("accepts a token within maxAgeMs", async () => {
    const issuedAt = 1_000_000;
    const token = await issueJoinToken(SECRET, { roomId: "velvet-lobby", clientId: "client-a", issuedAt });
    const ok = await verifyJoinToken(
      SECRET,
      token,
      { roomId: "velvet-lobby", clientId: "client-a" },
      { now: issuedAt + 100, maxAgeMs: 500 },
    );
    expect(ok).toBe(true);
  });
});
