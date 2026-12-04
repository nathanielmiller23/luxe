#!/usr/bin/env node
/**
 * Local two-client smoke test against a real `wrangler dev` (Miniflare)
 * instance of this Worker + its RoomDurableObject. This is what R4's
 * acceptance criterion means by "demonstrated with an automated test that
 * runs two simulated clients against the same Durable Object" — it is run
 * against the actual local runtime, not asserted from a written
 * description. It never deploys anything.
 *
 * Usage: start `wrangler dev` separately, then:
 *   WORKER_BASE_URL=http://127.0.0.1:8787 node scripts/worker-smoke.mjs
 */

const BASE_URL = process.env.WORKER_BASE_URL ?? "http://127.0.0.1:8787";
const HTTP_BASE = BASE_URL.replace(/^ws/, "http");
const WS_BASE = BASE_URL.replace(/^http/, "ws");
// Rooms must exist now: main() creates this one first.
let ROOM_ID = "";
const PROTOCOL_VERSION = "1";

let failures = 0;

function check(label, condition) {
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    console.error(`  FAIL ${label}`);
    failures += 1;
  }
}

/** A token with a fresh, server-issued identity: `{ clientId, clientKey, token }`. */
async function requestToken() {
  const res = await fetch(`${HTTP_BASE}/rooms/${ROOM_ID}/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    throw new Error(`token request failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

async function createRoom(body) {
  const res = await fetch(`${HTTP_BASE}/rooms`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function tokenFor(roomId, body) {
  const res = await fetch(`${HTTP_BASE}/rooms/${roomId}/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

function connect(roomId = ROOM_ID) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/rooms/${roomId}/connect`);
    const timer = setTimeout(() => reject(new Error("WebSocket open timed out")), 5000);
    ws.addEventListener("open", () => {
      clearTimeout(timer);
      resolve(ws);
    });
    ws.addEventListener("error", (event) => {
      clearTimeout(timer);
      reject(event);
    });
  });
}

function nextFrame(ws, predicate, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for frame matching ${predicate}`)), timeoutMs);
    function onMessage(event) {
      const frame = JSON.parse(event.data);
      if (!predicate || predicate(frame)) {
        clearTimeout(timer);
        ws.removeEventListener("message", onMessage);
        resolve(frame);
      }
    }
    ws.addEventListener("message", onMessage);
  });
}

function send(ws, frame) {
  ws.send(JSON.stringify(frame));
}

async function main() {
  // --- Rooms: created, listed, looked up; unknown rooms don't issue tokens ---
  const created = await createRoom({ name: "Smoke test", description: "Created by worker-smoke", visibility: "public" });
  ROOM_ID = created.body.roomId;
  console.log(`Worker smoke test against ${BASE_URL}, room ${ROOM_ID}`);
  check("a public room is created with a server-generated code", created.status === 201 && /^[a-z2-7]{10}$/.test(ROOM_ID ?? ""));
  const listing = await (await fetch(`${HTTP_BASE}/rooms`)).json();
  check("the directory lists the default rooms and the new public room", ["01", "02", "04", ROOM_ID].every((id) => listing.rooms.some((r) => r.roomId === id)));
  const info = await (await fetch(`${HTTP_BASE}/rooms/${ROOM_ID}`)).json();
  check("a room's summary is available by code", info.name === "Smoke test" && info.private === false);
  check("a room that was never created issues no token (404)", (await tokenFor("neverexists", { clientId: "x" })).status === 404);

  // --- Two clients request room-scoped join tokens over plain HTTP ---
  const alice = await requestToken();
  const bob = await requestToken();
  check("alice token issued", typeof alice.token === "string" && alice.token.length > 0);
  check("bob token issued", typeof bob.token === "string" && bob.token.length > 0);
  check("each token request without an identity gets its own clientId and client key", alice.clientId !== bob.clientId && typeof alice.clientKey === "string");
  const kept = await tokenFor(ROOM_ID, { clientId: alice.clientId, clientKey: alice.clientKey });
  check("a clientId presented with its client key is kept", kept.body.clientId === alice.clientId);
  const borrowed = await tokenFor(ROOM_ID, { clientId: alice.clientId });
  check("someone else's clientId without its key gets a different identity (no impersonation)", borrowed.status === 200 && borrowed.body.clientId !== alice.clientId);

  // --- Both connect and join ---
  const aliceWs = await connect();
  const bobWs = await connect();

  send(aliceWs, { type: "join", protocolVersion: PROTOCOL_VERSION, roomId: ROOM_ID, token: alice.token, clientId: alice.clientId, displayName: "Alice" });
  const aliceJoined = await nextFrame(aliceWs, (f) => f.type === "joined");
  check("alice receives joined at sequence 0", aliceJoined.sequence === 0);

  const alicePresenceWait = nextFrame(aliceWs, (f) => f.type === "presence" && f.participants.length === 2);
  send(bobWs, { type: "join", protocolVersion: PROTOCOL_VERSION, roomId: ROOM_ID, token: bob.token, clientId: bob.clientId, displayName: "Bob" });
  const bobJoined = await nextFrame(bobWs, (f) => f.type === "joined");
  check("bob receives joined at sequence 0", bobJoined.sequence === 0);
  const presence = await alicePresenceWait;
  check(
    "presence lists both participants by name, in join order",
    JSON.stringify(presence.participants) === JSON.stringify([{ clientId: alice.clientId, displayName: "Alice" }, { clientId: bob.clientId, displayName: "Bob" }]),
  );

  // --- Typing is relayed to the others with the typist's name ---
  const bobTypingWait = nextFrame(bobWs, (f) => f.type === "typing");
  send(aliceWs, { type: "typing", active: true });
  const typingFrame = await bobTypingWait;
  check("typing is relayed to others with the typist's name", typingFrame.clientId === alice.clientId && typingFrame.displayName === "Alice" && typingFrame.active === true);

  // --- A bad token is rejected without killing the connection ---
  const thirdWs = await connect();
  send(thirdWs, { type: "join", protocolVersion: PROTOCOL_VERSION, roomId: ROOM_ID, token: "not-a-real-token", clientId: "mallory" });
  const rejected = await nextFrame(thirdWs, (f) => f.type === "error");
  check("invalid token is rejected with unauthorized", rejected.code === "unauthorized");
  thirdWs.close();

  // --- Ordered delivery + broadcast: alice sends, bob receives, alice gets ack ---
  // Listeners first, so no frame can arrive before we're waiting for it.
  const ack1Wait = nextFrame(aliceWs, (f) => f.type === "ack");
  const aliceSawM1Wait = nextFrame(aliceWs, (f) => f.type === "message" && f.text === "hello from alice");
  const bobSawM1Wait = nextFrame(bobWs, (f) => f.type === "message" && f.text === "hello from alice");
  send(aliceWs, { type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: "m1", text: "hello from alice" });
  const [ack1, aliceSawM1, bobSawM1] = await Promise.all([ack1Wait, aliceSawM1Wait, bobSawM1Wait]);
  check("alice receives an ack for her send", ack1.idempotencyId === "m1" && ack1.sequence === 1);
  check("bob receives the broadcast message in order", bobSawM1.sequence === 1);
  check("alice receives her own message as a broadcast, identical to bob's", JSON.stringify(aliceSawM1) === JSON.stringify(bobSawM1));
  check("a message carries its author's display name", bobSawM1.authorName === "Alice");

  // --- Duplicate rejection: retrying the same idempotencyId doesn't double-broadcast ---
  let secondBroadcastSeen = false;
  const extraListener = (event) => {
    const frame = JSON.parse(event.data);
    if (frame.type === "message" && frame.text === "hello from alice") secondBroadcastSeen = true;
  };
  bobWs.addEventListener("message", extraListener);
  send(aliceWs, { type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: "m1", text: "hello from alice" });
  const ack1Retry = await nextFrame(aliceWs, (f) => f.type === "ack");
  await new Promise((r) => setTimeout(r, 300));
  bobWs.removeEventListener("message", extraListener);
  check("retried idempotencyId gets the same sequence back", ack1Retry.sequence === ack1.sequence);
  check("retried idempotencyId is not re-broadcast", !secondBroadcastSeen);

  // --- A second real message, then bob disconnects and resumes, missing nothing ---
  send(aliceWs, { type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: "m2", text: "second message" });
  await nextFrame(aliceWs, (f) => f.type === "ack");
  await nextFrame(bobWs, (f) => f.type === "message" && f.text === "second message");

  bobWs.close();
  await new Promise((r) => setTimeout(r, 200));

  const bobResumeWs = await connect();
  send(bobResumeWs, {
    type: "resume",
    protocolVersion: PROTOCOL_VERSION,
    roomId: ROOM_ID,
    token: bob.token,
    clientId: bob.clientId,
    lastSeenSequence: 0,
  });
  const resumeJoined = await nextFrame(bobResumeWs, (f) => f.type === "joined");
  const replay1 = await nextFrame(bobResumeWs, (f) => f.type === "message");
  const replay2 = await nextFrame(bobResumeWs, (f) => f.type === "message");
  check("resume reports the current sequence", resumeJoined.sequence === 2);
  check("resume replays missed messages with no gaps, in order", replay1.sequence === 1 && replay2.sequence === 2);

  // --- A client joining later receives the room's history after joined ---
  const carol = await requestToken();
  const carolWs = await connect();
  const carolFrames = [];
  carolWs.addEventListener("message", (event) => carolFrames.push(JSON.parse(event.data)));
  send(carolWs, { type: "join", protocolVersion: PROTOCOL_VERSION, roomId: ROOM_ID, token: carol.token, clientId: carol.clientId });
  await new Promise((r) => setTimeout(r, 500));
  check(
    "a late joiner gets joined, then the history in order",
    carolFrames.filter((f) => f.type !== "presence").map((f) => f.type).join(",") === "joined,message,message" && carolFrames[1].sequence === 1 && carolFrames[2].sequence === 2,
  );
  carolWs.close();

  // --- Heartbeat ---
  send(aliceWs, { type: "ping" });
  const pong = await nextFrame(aliceWs, (f) => f.type === "pong");
  check("ping is answered with pong", pong.type === "pong");

  // --- A malformed frame is rejected without crashing the connection or the room ---
  aliceWs.send("not valid json");
  const invalidFrameError = await nextFrame(aliceWs, (f) => f.type === "error");
  check("malformed input is rejected as invalid_frame", invalidFrameError.code === "invalid_frame");

  // The connection must still be usable after the rejection.
  send(aliceWs, { type: "send", protocolVersion: PROTOCOL_VERSION, idempotencyId: "m3", text: "still alive" });
  const ack3 = await nextFrame(aliceWs, (f) => f.type === "ack");
  check("the room keeps working after a malformed frame", ack3.sequence === 3);

  // --- Trust boundary: input validation and token issuance limits ---
  const tokenStatus = async (room, body) =>
    (await fetch(`${HTTP_BASE}/rooms/${room}/token`, { method: "POST", headers: { "content-type": "application/json" }, body })).status;
  check("a room id that needs escaping is rejected with 400", (await tokenStatus("a%20b", "{}")) === 400);
  check("an invalid clientId is rejected with 400", (await tokenStatus(ROOM_ID, JSON.stringify({ clientId: "has space" }))) === 400);
  const burstRoom = "02"; // a default room: exists without being created
  const statuses = [];
  for (let i = 0; i < 25; i++) statuses.push(await tokenStatus(burstRoom, "{}"));
  check("token issuance is rate limited per room and IP (burst of 20, then 429)", statuses.slice(0, 20).every((s) => s === 200) && statuses.slice(20).every((s) => s === 429));

  // --- Private rooms: unlisted, password checked, wrong guesses locked out ---
  const priv = await createRoom({ name: "Smoke private", visibility: "private", password: "correct horse battery" });
  const privId = priv.body.roomId;
  check("a private room is created", priv.status === 201 && priv.body.private === true);
  const listing2 = await (await fetch(`${HTTP_BASE}/rooms`)).json();
  check("a private room is not listed", !listing2.rooms.some((r) => r.roomId === privId));
  const noPassword = await tokenFor(privId, {});
  check("a private room without a password: 401 password_required", noPassword.status === 401 && noPassword.body.error === "password_required");
  const wrong = await tokenFor(privId, { password: "wrong horse" });
  check("a wrong password: 401 password_rejected", wrong.status === 401 && wrong.body.error === "password_rejected");
  const right = await tokenFor(privId, { password: "correct horse battery" });
  check("the right password issues a token with an expiry", right.status === 200 && typeof right.body.token === "string" && right.body.expiresAt > Date.now());
  const danaWs = await connect(privId);
  send(danaWs, { type: "join", protocolVersion: PROTOCOL_VERSION, roomId: privId, token: right.body.token, clientId: right.body.clientId });
  check("that token joins the private room", (await nextFrame(danaWs, (f) => f.type === "joined" || f.type === "error")).type === "joined");
  danaWs.close();
  const replay = await tokenFor(privId, {});
  check("a token for another client still needs the password", replay.status === 401);
  const guesses = [];
  for (let i = 0; i < 4; i++) guesses.push((await tokenFor(privId, { password: `guess-${i}-guess` })).status);
  const lockedOut = await tokenFor(privId, { password: "correct horse battery" });
  check("after 5 wrong passwords even the right one gets 429 for a while", guesses.every((g) => g === 401) && lockedOut.status === 429);

  // --- Owners and moderation (the public room created above) ---
  check("creating a room returns its owner key, once, to the creator", /^o_[A-Za-z0-9_-]{43}$/.test(created.body.ownerKey ?? ""));
  check("the directory never lists an owner key", !JSON.stringify(listing2).includes(created.body.ownerKey));
  const ownerToken = await tokenFor(ROOM_ID, { roomKey: created.body.ownerKey });
  check("the owner key issues an owner token", ownerToken.status === 200 && ownerToken.body.role === "owner");
  const wrongKey = await tokenFor(ROOM_ID, { roomKey: `o_${"A".repeat(43)}` });
  check("a wrong room key is refused (403 key_rejected)", wrongKey.status === 403 && wrongKey.body.error === "key_rejected");
  const ownerWs = await connect();
  const ownerAdminWait = nextFrame(ownerWs, (f) => f.type === "admin");
  send(ownerWs, { type: "join", protocolVersion: PROTOCOL_VERSION, roomId: ROOM_ID, token: ownerToken.body.token, clientId: ownerToken.body.clientId, displayName: "Owner" });
  const ownerJoined = await nextFrame(ownerWs, (f) => f.type === "joined");
  check("the owner joins with the owner role and gets the management state", ownerJoined.role === "owner" && (await ownerAdminWait).locked === false);

  send(aliceWs, { type: "moderate", action: "lock" });
  const refusedModeration = await nextFrame(aliceWs, (f) => f.type === "moderation_result");
  check("a participant can't moderate (refused in words)", refusedModeration.ok === false && /owner or a moderator/.test(refusedModeration.message));

  const deletedWait = nextFrame(bobResumeWs, (f) => f.type === "message_deleted");
  send(ownerWs, { type: "moderate", action: "delete_message", sequence: 3 });
  const deleted = await deletedWait;
  check("the owner deletes a message and everyone is told", deleted.sequence === 3);
  const lateFrames = [];
  const lateWs = await connect();
  const late = await requestToken();
  lateWs.addEventListener("message", (event) => lateFrames.push(JSON.parse(event.data)));
  send(lateWs, { type: "join", protocolVersion: PROTOCOL_VERSION, roomId: ROOM_ID, token: late.token, clientId: late.clientId });
  await new Promise((r) => setTimeout(r, 400));
  check("a deleted message isn't in the history a new joiner gets", !lateFrames.some((f) => f.type === "message" && f.sequence === 3));
  lateWs.close();

  const removedWait = nextFrame(bobResumeWs, (f) => f.type === "removed");
  send(ownerWs, { type: "moderate", action: "ban", clientId: bob.clientId });
  check("a banned participant is told and disconnected", (await removedWait).reason === "banned");
  const bobAgain = await tokenFor(ROOM_ID, { clientId: bob.clientId, clientKey: bob.clientKey });
  check("a banned client gets no new token (403 banned)", bobAgain.status === 403 && bobAgain.body.error === "banned");

  send(ownerWs, { type: "moderate", action: "lock" });
  check("the owner locks the room", (await nextFrame(ownerWs, (f) => f.type === "moderation_result")).ok === true);
  const newcomer = await tokenFor(ROOM_ID, {});
  check("a locked room issues no token to someone new (403 locked)", newcomer.status === 403 && newcomer.body.error === "locked");
  const ownerAgain = await tokenFor(ROOM_ID, { roomKey: created.body.ownerKey });
  check("the owner key still works while locked", ownerAgain.status === 200);
  ownerWs.close();

  aliceWs.close();
  bobResumeWs.close();

  console.log(failures === 0 ? `\nPASS (${ROOM_ID})` : `\n${failures} check(s) FAILED (${ROOM_ID})`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error("Smoke test crashed:", error);
  process.exit(1);
});
