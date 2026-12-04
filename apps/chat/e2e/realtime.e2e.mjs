#!/usr/bin/env node
/**
 * Roadmap Iteration 4 exit check, end to end: "two browsers receive the same message order,
 * reconnect without duplicates, and reject unauthorized room entry."
 *
 * 1. Starts the Worker with `wrangler dev` (local Miniflare, fresh storage in a temp dir) and
 *    runs the two-client protocol smoke test against it. That covers unauthorized entry,
 *    duplicate rejection, resume, and malformed input.
 * 2. Builds the chat app against that Worker (NEXT_PUBLIC_CHAT_GATEWAY_URL) into its own
 *    distDir, so the normal `.next` is untouched, and serves it with `next start`.
 * 3. Drives real Chromium browsers through the app:
 *    - both connect, and each sees its own and the other's messages in the same order;
 *    - a reload and a newly opened browser see the history;
 *    - the Worker is restarted, so every socket drops. Both browsers report the disconnect,
 *      reconnect, and keep identical transcripts with no duplicates. The history survives the
 *      restart because the Durable Object's storage persists;
 *    - while the Worker is down, A sends two messages (shown as not sent yet) and reloads; they
 *      survive the reload and reach every browser once each, in order, after the restart;
 *    - display names, presence, and typing between the two browsers;
 *    - a public room created in one browser appears in the other's list;
 *    - a private room is unlisted, asks for its password when joined by code, refuses a wrong
 *      one, opens with the right one, and reopens after a reload without the password.
 * Every request outside the app and the Worker is blocked and counted.
 *
 *   node e2e/realtime.e2e.mjs
 */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { APP_DIR, checklist } from "./lib/app.mjs";

const WORKER_DIR = resolve(APP_DIR, "../worker");
const DIST = ".next-realtime";
const { check, finish } = checklist();

async function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url, ok, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (ok((await fetch(url)).status)) return true;
    } catch {}
    await sleep(500);
  }
  return false;
}

const processes = [];
function start(cmd, args, opts) {
  const child = spawn(cmd, args, { ...opts, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  processes.push(child);
  return { child, log: () => log };
}
function stop(child) {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {}
}

const workerPort = await freePort();
const appPort = await freePort();
const gateway = `http://127.0.0.1:${workerPort}`;
const appOrigin = `http://127.0.0.1:${appPort}`;
const persistDir = mkdtempSync(join(tmpdir(), "luxe-realtime-"));
const nextBin = createRequire(join(APP_DIR, "package.json")).resolve("next/dist/bin/next");
const nextEnvPath = join(APP_DIR, "next-env.d.ts");
const nextEnv = readFileSync(nextEnvPath, "utf8");

function startWorker() {
  return start(
    "npx",
    ["wrangler", "dev", "--ip", "127.0.0.1", "--port", String(workerPort), "--persist-to", persistDir, "--var", "JOIN_TOKEN_SECRET:e2e-only-secret-not-for-deploy", "--var", `ALLOWED_ORIGINS:${appOrigin}`],
    { cwd: WORKER_DIR, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" } },
  );
}

let browser;
try {
  // --- Worker, then the protocol smoke test --------------------------------------------------
  let worker = startWorker();
  if (!(await waitFor(`${gateway}/nope`, (s) => s === 404))) throw new Error(`wrangler dev did not come up\n${worker.log().slice(-3000)}`);
  const smoke = spawnSync(process.execPath, ["scripts/worker-smoke.mjs"], { cwd: WORKER_DIR, env: { ...process.env, WORKER_BASE_URL: gateway }, encoding: "utf8" });
  console.log(smoke.stdout.trim().split("\n").map((l) => `    smoke: ${l}`).join("\n"));
  check("protocol smoke test passes against the Worker (unauthorized entry rejected, no duplicate broadcast)", smoke.status === 0, smoke.status === 0 ? "" : smoke.stderr.slice(-500));
  // Fresh in-memory rate limits for the browser phase: the smoke test spent this IP's room
  // creation budget. Storage persists across the restart.
  stop(worker.child);
  await sleep(500);
  worker = startWorker();
  if (!(await waitFor(`${gateway}/nope`, (s) => s === 404))) throw new Error("wrangler dev did not restart");

  // --- The app, built against this Worker ----------------------------------------------------
  const appEnv = { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_CHAT_GATEWAY_URL: gateway, LUXE_BUNDLE_DIST_DIR: DIST };
  const build = spawnSync(process.execPath, [nextBin, "build"], { cwd: APP_DIR, env: appEnv, encoding: "utf8" });
  writeFileSync(nextEnvPath, nextEnv);
  if (build.status !== 0) throw new Error(`next build failed\n${build.stdout.slice(-2000)}\n${build.stderr.slice(-2000)}`);
  start(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: APP_DIR, env: appEnv });
  if (!(await waitFor(appOrigin, (s) => s === 200, 30_000))) throw new Error("next start did not come up");

  // --- Browsers ------------------------------------------------------------------------------
  browser = await chromium.launch();
  const blocked = [];
  let phase = "steady";
  // "auth" covers a deliberate wrong password, whose 401 the browser logs as a console error.
  const errors = { steady: [], restart: [], auth: [] };
  async function openBrowser() {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith(appOrigin) || url.startsWith(gateway) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
      blocked.push(url);
      return route.abort();
    });
    const page = await context.newPage();
    page.on("console", (m) => m.type() === "error" && errors[phase].push(m.text()));
    page.on("pageerror", (e) => errors[phase].push(String(e)));
    await page.goto(appOrigin, { waitUntil: "networkidle" });
    return page;
  }
  const status = (page) => page.locator(".luxe-app__topbar-meta .luxe-badge").first().textContent().catch(() => "");
  const waitStatus = (page, text, timeout = 20_000) =>
    page.waitForFunction((t) => (document.querySelector(".luxe-app__topbar-meta")?.textContent ?? "").includes(t), text, { timeout }).then(() => true, () => false);
  const transcript = (page) => page.locator(".luxe-message p").allTextContents();
  const waitTranscript = (page, expected, timeout = 15_000) =>
    page
      .waitForFunction((e) => JSON.stringify([...document.querySelectorAll(".luxe-message p")].map((p) => p.textContent)) === e, JSON.stringify(expected), { timeout })
      .then(() => true, () => false);
  async function send(page, text) {
    const composer = page.getByLabel("Message", { exact: true });
    await composer.fill(text);
    await composer.press("Enter");
  }

  const a = await openBrowser();
  const b = await openBrowser();
  check("browser A loads and connects", await waitStatus(a, "Connected"), await status(a));
  check("browser B loads and connects", await waitStatus(b, "Connected"), await status(b));

  await send(a, "one from A");
  check("A sees its own message live", await waitTranscript(a, ["one from A"]), JSON.stringify(await transcript(a)));
  check("B receives A's message", await waitTranscript(b, ["one from A"]), JSON.stringify(await transcript(b)));
  await send(b, "two from B");
  const two = ["one from A", "two from B"];
  check("B sees its own message live", await waitTranscript(b, two), JSON.stringify(await transcript(b)));
  check("A receives B's message", await waitTranscript(a, two), JSON.stringify(await transcript(a)));
  check("own messages are marked as the current user's", (await a.locator(".luxe-message[data-current-user]").allTextContents()).some((t) => t.includes("one from A")));

  await b.reload({ waitUntil: "networkidle" });
  check("after a reload, B shows the room history in order", (await waitStatus(b, "Connected")) && (await waitTranscript(b, two)), JSON.stringify(await transcript(b)));
  const c = await openBrowser();
  check("a newly opened browser C shows the room history in order", (await waitStatus(c, "Connected")) && (await waitTranscript(c, two)), JSON.stringify(await transcript(c)));

  // --- Restart the Worker: every socket drops ----------------------------------------------
  phase = "restart";
  stop(worker.child);
  const lost = await a
    .waitForFunction(() => /Not connected|Reconnecting/.test(document.querySelector(".luxe-app__topbar-meta")?.textContent ?? ""), null, { timeout: 15_000 })
    .then(() => true, () => false);
  check("A reports the lost connection", lost, await status(a));

  // --- Offline outbox: A writes while the Worker is down, and reloads before it's back -------
  const pendingStatus = (page) => page.locator(".luxe-message[data-delivery] footer strong").allTextContents();
  await send(a, "queued one");
  await send(a, "queued two");
  const queued = ["queued one", "queued two"];
  check("messages sent while disconnected show in order as not sent yet", (await waitTranscript(a, [...two, ...queued])) && (await pendingStatus(a)).every((t) => t === "Not sent yet") && (await pendingStatus(a)).length === 2, JSON.stringify(await pendingStatus(a)));
  check("sending while disconnected clears the composer", (await a.getByLabel("Message", { exact: true }).inputValue()) === "");
  await a.reload({ waitUntil: "domcontentloaded" });
  check("the unsent messages survive a reload in the same tab", await waitTranscript(a, queued), JSON.stringify(await transcript(a)));

  worker = startWorker();
  if (!(await waitFor(`${gateway}/nope`, (s) => s === 404))) throw new Error("wrangler dev did not restart");
  const reconnected = (await waitStatus(a, "Connected", 30_000)) && (await waitStatus(b, "Connected", 30_000)) && (await waitStatus(c, "Connected", 30_000));
  check("all browsers reconnect after the Worker restarts", reconnected, `${await status(a)} | ${await status(b)} | ${await status(c)}`);
  const afterQueue = [...two, ...queued];
  for (const [name, page] of [["A", a], ["B", b], ["C", c]]) {
    check(`${name} shows the queued messages once each, in order, after reconnecting`, await waitTranscript(page, afterQueue), JSON.stringify(await transcript(page)));
  }
  check("no message on A is still marked unsent", (await a.locator(".luxe-message[data-delivery]").count()) === 0);
  await sleep(500);
  phase = "steady";

  await send(a, "three after restart");
  const three = [...afterQueue, "three after restart"];
  for (const [name, page] of [["A", a], ["B", b], ["C", c]]) {
    check(`${name} shows every message once each, in order, after reconnecting`, await waitTranscript(page, three), JSON.stringify(await transcript(page)));
  }
  const fresh = await openBrowser();
  check("the history survived the restart (Durable Object storage)", (await waitStatus(fresh, "Connected")) && (await waitTranscript(fresh, three)), JSON.stringify(await transcript(fresh)));

  // --- Names, presence, and typing --------------------------------------------------------
  const rename = async (page, name) => {
    const field = page.getByLabel("Your name");
    await field.fill(name);
    await page.getByRole("button", { name: "Save name" }).click();
  };
  await rename(a, "Avery");
  await rename(b, "Blake");
  const presenceOf = (page) => page.locator(".luxe-app__topbar-meta .luxe-presence").getAttribute("aria-label").catch(() => "");
  const waitPresence = (page, text) =>
    page.waitForFunction((t) => (document.querySelector(".luxe-app__topbar-meta .luxe-presence")?.getAttribute("aria-label") ?? "").includes(t), text, { timeout: 15_000 }).then(() => true, () => false);
  check("presence shows who is here, by name", (await waitPresence(a, "Avery")) && (await waitPresence(a, "Blake")), await presenceOf(a));
  await a.getByLabel("Message", { exact: true }).fill("still typ");
  const typingSeen = await b.waitForFunction(() => document.querySelector(".luxe-typing")?.textContent === "Avery is typing…", null, { timeout: 10_000 }).then(() => true, () => false);
  check("the other browser sees “Avery is typing…”", typingSeen, await b.locator(".luxe-typing").textContent());
  await a.getByLabel("Message", { exact: true }).press("Enter");
  const typingCleared = await b.waitForFunction(() => (document.querySelector(".luxe-typing")?.textContent ?? "") === "", null, { timeout: 10_000 }).then(() => true, () => false);
  check("sending clears the typing indicator", typingCleared, await b.locator(".luxe-typing").textContent());
  const lastAuthor = await b.locator(".luxe-message").last().locator(".luxe-message__identity strong").textContent();
  check("the other browser shows the message under the sender's name", lastAuthor === "Avery", lastAuthor ?? "");

  // --- A public room: created in one browser, listed in another --------------------------
  await a.getByRole("button", { name: "Create room" }).click();
  await a.getByLabel("Room name").fill("Design review");
  await a.getByRole("button", { name: "Create room" }).last().click();
  const inNewRoom = await a.waitForFunction(() => document.querySelector(".luxe-app__room-title h1")?.textContent === "Design review", null, { timeout: 15_000 }).then(() => true, () => false);
  check("creating a public room opens it", inNewRoom && (await waitStatus(a, "Connected")));
  await b.reload({ waitUntil: "networkidle" });
  check("the new public room appears in the other browser's list", (await b.locator(".luxe-room-item", { hasText: "Design review" }).count()) === 1);

  // --- A private room: unlisted, joined by code and password ------------------------------
  await a.getByRole("button", { name: "Create room" }).click();
  await a.getByLabel("Room name").fill("Board");
  await a.getByText("Private", { exact: true }).click();
  await a.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await a.getByLabel("Confirm password").fill("correct horse battery");
  await a.getByRole("button", { name: "Create room" }).last().click();
  const inPrivate = await a.waitForFunction(() => document.querySelector(".luxe-app__room-title h1")?.textContent === "Board", null, { timeout: 15_000 }).then(() => true, () => false);
  check("creating a private room opens it for its creator, without a second password prompt", inPrivate && (await waitStatus(a, "Connected")), await status(a));
  const code = ((await a.locator(".luxe-app__share-code strong").textContent()) ?? "").trim();
  check("the private room shows its code for sharing", /^[a-z2-7]{10}$/.test(code), code);
  await b.reload({ waitUntil: "networkidle" });
  check("the private room is not in the other browser's list", (await b.locator(".luxe-room-item", { hasText: "Board" }).count()) === 0);

  // From here a 401 is expected: the room asks for its password, then refuses a wrong one.
  phase = "auth";
  await b.getByRole("button", { name: "Join with a code" }).click();
  await b.getByLabel("Room code").fill(code);
  await b.getByRole("button", { name: "Join room" }).click();
  const prompted = await b.waitForFunction(() => document.querySelector("#join-room-title")?.textContent === "Board is private", null, { timeout: 15_000 }).then(() => true, () => false);
  check("joining a private room by code asks for its password", prompted);
  await b.getByLabel("Password", { exact: true }).fill("wrong horse");
  await b.getByRole("button", { name: "Unlock room" }).click();
  const rejected = await b.waitForFunction(() => document.querySelector(".luxe-room-form__error")?.textContent === "That password isn't right.", null, { timeout: 15_000 }).then(() => true, () => false);
  check("a wrong password is refused in words", rejected);
  await b.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await b.getByRole("button", { name: "Unlock room" }).click();
  check("the right password opens the room", await waitStatus(b, "Connected", 20_000), await status(b));
  phase = "steady";
  await send(a, "board only");
  check("both browsers share the private room's messages", (await waitTranscript(b, ["board only"])) && (await waitTranscript(a, ["board only"])), JSON.stringify(await transcript(b)));
  check("the joined private room is remembered in the list", (await b.locator(".luxe-room-item", { hasText: "Board" }).count()) === 1);
  await b.reload({ waitUntil: "networkidle" });
  await b.locator(".luxe-room-item", { hasText: "Board" }).click();
  check("after a reload the private room opens without the password (room pass)", (await waitStatus(b, "Connected", 20_000)) && (await waitTranscript(b, ["board only"])), await status(b));
  const stored = await b.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  check("the password is stored nowhere in the browser", !stored.includes("correct horse battery"));

  // --- Owners and moderation, in Board (A created it, so A owns it) -----------------------
  const seen = (page, text, timeout = 15_000) => page.waitForFunction((t) => document.body.textContent.includes(t), text, { timeout }).then(() => true, () => false);
  const kickerIs = (page, text) => page.waitForFunction((t) => document.querySelector(".luxe-empty-room .luxe-kicker")?.textContent === t, text, { timeout: 15_000 }).then(() => true, () => false);
  const manageShown = (page, timeout = 15_000) => page.getByRole("button", { name: "Manage room" }).waitFor({ timeout }).then(() => true, () => false);
  check("the creator is the room's owner", await manageShown(a));
  check("a participant has no management controls", (await b.getByRole("button", { name: "Manage room" }).count()) === 0 && (await b.locator(".luxe-message__moderation").count()) === 0);

  await send(b, "please remove this");
  await waitTranscript(a, ["board only", "please remove this"]);
  await a.getByRole("button", { name: "Remove message 02" }).click();
  await a.getByRole("button", { name: "Remove message", exact: true }).click();
  check("the owner removes a message for everyone, after confirming", (await waitTranscript(a, ["board only"])) && (await waitTranscript(b, ["board only"])), JSON.stringify(await transcript(b)));

  await a.getByRole("button", { name: "Manage room" }).click();
  await a.getByRole("button", { name: "Remove Blake" }).click();
  check("removing someone signs them out and tells them, in words", await kickerIs(b, "Removed"));
  check("the owner is told what happened", await seen(a, "Removed Blake."));
  await b.getByRole("button", { name: "Join again" }).click();
  check("someone removed can join again", await waitStatus(b, "Connected", 20_000), await status(b));

  await a.getByLabel("Moderator name").fill("Blake");
  await a.getByRole("button", { name: "Create moderator key" }).click();
  await seen(a, "Moderator key created.");
  const modKey = await a.getByLabel("New moderator key").inputValue();
  check("the owner creates a moderator key, shown once", /^m_[A-Za-z0-9_-]{43}$/.test(modKey), modKey);
  await b.getByRole("button", { name: "Join with a code" }).click();
  await b.getByLabel("Room code").fill(code);
  await b.getByLabel("Owner or moderator key").fill(modKey);
  await b.getByRole("button", { name: "Join room" }).click();
  check("the key makes the other browser a moderator", (await manageShown(b, 20_000)) && (await waitStatus(b, "Connected")));
  check("the moderator can remove messages", (await b.locator(".luxe-message__moderation").count()) > 0);
  await a.getByRole("button", { name: "Revoke the key for Blake" }).click();
  await a.getByRole("button", { name: "Revoke key" }).click();
  const demoted = await b.getByRole("button", { name: "Manage room" }).waitFor({ state: "detached", timeout: 15_000 }).then(() => true, () => false);
  check("revoking the key makes them a participant again, at once", demoted && (await b.locator(".luxe-message__moderation").count()) === 0);

  // From here 401s and 403s are expected (a new password, a ban, a locked room).
  phase = "auth";
  await a.getByLabel("New password").fill("a brand new password");
  await a.getByRole("button", { name: "Change password" }).click();
  check("changing the password signs participants out and asks for the new one", await seen(b, "The password changed."));
  check("the owner stays in the room", await waitStatus(a, "Connected"));
  await b.getByLabel("Password", { exact: true }).fill("a brand new password");
  await b.getByRole("button", { name: "Unlock room" }).click();
  check("the new password lets them back in", await waitStatus(b, "Connected", 20_000), await status(b));

  await a.getByRole("button", { name: "Ban Blake" }).click();
  await a.getByRole("button", { name: "Ban Blake" }).click(); // the confirmation
  check("a ban signs them out and says so", await kickerIs(b, "Banned"));
  await b.reload({ waitUntil: "networkidle" });
  await b.locator(".luxe-room-item", { hasText: "Board" }).click();
  check("the ban holds after a reload", await kickerIs(b, "Banned"));
  check("the ban is listed for the owner", await seen(a, "Lift ban"));
  check("the moderation log records each action in words", (await seen(a, "Avery (owner) banned Blake.")) && (await seen(a, "Avery (owner) changed the password.")) && (await seen(a, "Avery (owner) removed a message from Blake.")));

  await a.getByRole("button", { name: "Lock room" }).click();
  check("the owner locks the room", await seen(a, "Room locked."));
  const newcomer = await openBrowser();
  await newcomer.getByRole("button", { name: "Join with a code" }).click();
  await newcomer.getByLabel("Room code").fill(code);
  await newcomer.getByRole("button", { name: "Join room" }).click();
  check("a locked room keeps newcomers out, and says why", await kickerIs(newcomer, "Room locked"));
  phase = "steady";

  check("no request left the app and the Worker", blocked.length === 0, blocked.join(", "));
  check("no console errors outside the restart and wrong-password windows", errors.steady.length === 0, errors.steady.join(" | ").slice(0, 800));
} catch (e) {
  check("run completed without exceptions", false, String(e && e.message).slice(0, 2000));
} finally {
  await browser?.close();
  for (const p of processes) stop(p);
  writeFileSync(nextEnvPath, nextEnv);
  rmSync(join(APP_DIR, DIST), { recursive: true, force: true });
  rmSync(persistDir, { recursive: true, force: true });
}
process.exit(finish());
