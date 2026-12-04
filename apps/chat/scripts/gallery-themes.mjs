#!/usr/bin/env node
/**
 * Captures every app view in both themes, Luxe Classic and Luxe Quiet, for the side-by-side
 * section of docs/DESIGN_GALLERY.md. Both shots of a pair come from the same page state; only
 * `<html data-luxe-theme>` changes between them. It also audits both themes against the
 * measurable rules in DESIGN_STANDARDS.md (target sizes, horizontal scroll at 320px) and exits 1
 * on a violation.
 *
 * Local-mode views use the production build (`npm run build` first). Networked views (rooms,
 * passwords, presence, typing) build the app against a local `wrangler dev` Worker.
 *
 *   node apps/chat/scripts/gallery-themes.mjs [--out=DIR]
 */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");
const APP = join(ROOT, "apps/chat");
const WORKER = join(ROOT, "apps/worker");
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const OUT = resolve(args.out ?? join(ROOT, "docs/images/gallery-20261201-themes"));
const require = createRequire(join(APP, "package.json"));
const { chromium } = require("playwright");
const nextBin = require.resolve("next/dist/bin/next");
mkdirSync(OUT, { recursive: true });

const kids = [];
const start = (cmd, argv, opts) => {
  const p = spawn(cmd, argv, { ...opts, detached: true, stdio: "ignore" });
  kids.push(p);
  return p;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url, ok) {
  for (let i = 0; i < 180; i++) {
    try {
      if (ok((await fetch(url)).status)) return;
    } catch {}
    await sleep(500);
  }
  throw new Error(`${url} did not come up`);
}

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const shots = [];

/**
 * Switches through the app's own theme store: writes the stored choice and fires the same
 * `storage` event another tab would, so the selector, the store, and <html> all agree.
 */
const setTheme = (page, theme) =>
  page.evaluate((t) => {
    localStorage.setItem("luxe-chat:theme:v2", t);
    window.dispatchEvent(new StorageEvent("storage", { key: "luxe-chat:theme:v2" }));
  }, theme);

const violations = [];
/** §6.3: every visible interactive element at least 44×44 (its own box or its hit area). */
async function auditTargets(page, name) {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, label:has(input)")]
      .filter((el) => el.offsetParent !== null && getComputedStyle(el).visibility !== "hidden")
      .filter((el) => !(el.tagName === "INPUT" && el.closest("label")))
      .map((el) => {
        const r = el.getBoundingClientRect();
        // A positioned ::after can extend the hit area (the message label does this).
        const after = getComputedStyle(el, "::after");
        const hit = after.content !== "none" && after.position === "absolute" ? { w: parseFloat(after.width) || 0, h: parseFloat(after.height) || 0 } : { w: 0, h: 0 };
        return { what: (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40), w: Math.round(Math.max(r.width, hit.w)), h: Math.round(Math.max(r.height, hit.h)) };
      })
      .filter((t) => t.w < 44 || t.h < 44),
  );
  for (const t of small) violations.push(`${name}: target "${t.what}" is ${t.w}×${t.h}`);
}

/** Shoots the view in Luxe Classic, then in Luxe Quiet (both audited), then switches back. */
async function pair(page, name, { fullPage = false } = {}) {
  await setTheme(page, "classic");
  await sleep(250);
  await page.screenshot({ path: join(OUT, `${name}-classic.png`), fullPage });
  await auditTargets(page, `${name} (classic)`);
  await setTheme(page, "quiet");
  await sleep(250);
  await page.screenshot({ path: join(OUT, `${name}-quiet.png`), fullPage });
  await auditTargets(page, `${name} (quiet)`);
  await setTheme(page, "classic");
  shots.push(name);
  console.log(`  ${name}`);
}

let browser;
const nextEnv = readFileSync(join(APP, "next-env.d.ts"), "utf8");
const persist = mkdtempSync(join(tmpdir(), "themes-"));
try {
  browser = await chromium.launch();

  // --- Local mode ---------------------------------------------------------------------------
  start(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", "3201"], { cwd: APP, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_CHAT_GATEWAY_URL: "" } });
  const LOCAL = "http://127.0.0.1:3201";
  await waitFor(LOCAL, (s) => s === 200);
  const fresh = async (viewport = DESKTOP) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    await page.goto(LOCAL, { waitUntil: "networkidle" });
    return page;
  };

  let p = await fresh();
  await pair(p, "local-conversation");
  await p.locator(".luxe-message").nth(1).locator(".luxe-message__emotion-trigger").click();
  await p.getByRole("button", { name: /Full evidence trace/ }).click();
  await p.locator(".luxe-trace-list__row").first().click();
  await pair(p, "local-analysis-open");
  await p.getByRole("button", { name: "Back to draft" }).click();
  await p.getByRole("button", { name: "Turn analysis off" }).click();
  await pair(p, "local-analysis-off");
  await p.getByRole("button", { name: "Turn analysis on" }).click();
  await p.locator(".luxe-room-item", { hasText: "Northbound" }).click();
  await pair(p, "local-empty-room");
  await p.locator(".luxe-room-item", { hasText: "Archive" }).click();
  await pair(p, "local-restricted-room");

  // §10.7: no horizontal scrolling at 320px, in either theme.
  const narrow = await fresh({ width: 320, height: 700 });
  for (const theme of ["classic", "quiet"]) {
    await setTheme(narrow, theme);
    await sleep(200);
    const overflow = await narrow.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 0) violations.push(`320px ${theme}: scrolls horizontally by ${overflow}px`);
  }

  p = await fresh(MOBILE);
  await pair(p, "mobile-conversation");
  await p.getByRole("button", { name: "Rooms" }).click();
  await pair(p, "mobile-drawer");

  // --- Networked mode -----------------------------------------------------------------------
  const GW = "http://127.0.0.1:8801";
  const NET = "http://127.0.0.1:3202";
  start("npx", ["wrangler", "dev", "--ip", "127.0.0.1", "--port", "8801", "--persist-to", persist, "--var", "JOIN_TOKEN_SECRET:gallery-only-secret-0123456789", "--var", `ALLOWED_ORIGINS:${NET}`], {
    cwd: WORKER,
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
  });
  await waitFor(`${GW}/nope`, (s) => s === 404);
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_CHAT_GATEWAY_URL: GW, LUXE_BUNDLE_DIST_DIR: ".next-gallery" };
  const built = spawnSync(process.execPath, [nextBin, "build"], { cwd: APP, env, encoding: "utf8" });
  writeFileSync(join(APP, "next-env.d.ts"), nextEnv);
  if (built.status !== 0) throw new Error(built.stderr.slice(-2000));
  start(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", "3202"], { cwd: APP, env });
  await waitFor(NET, (s) => s === 200);
  const openNet = async (viewport = DESKTOP) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    await page.goto(NET, { waitUntil: "networkidle" });
    await page.waitForFunction(() => document.body.textContent.includes("Connected"), null, { timeout: 30000 });
    return page;
  };
  const rename = async (page, name) => {
    await page.getByLabel("Your name").fill(name);
    await page.getByRole("button", { name: "Save name" }).click();
    await sleep(800);
  };
  const say = async (page, text) => {
    const c = page.getByLabel("Message", { exact: true });
    await c.fill(text);
    await c.press("Enter");
    await sleep(500);
  };
  const a = await openNet();
  const b = await openNet();
  await rename(a, "Mika Sato");
  await rename(b, "Aoi Mercer");
  await say(a, "The deployment window moved to 01:30.");
  await say(b, "I am honestly relieved. Thank you for moving it.");
  await say(a, "I’m not sad, but I’m so happy for you!");
  await b.getByLabel("Message", { exact: true }).fill("Checking the access change now");
  await sleep(800);
  await pair(a, "net-room-presence-typing");

  await a.getByRole("button", { name: "Create room" }).click();
  await a.getByText("Private", { exact: true }).click();
  await a.getByRole("button", { name: "Create room" }).last().click();
  await pair(a, "net-create-room");
  await a.getByLabel("Room name").fill("Board");
  await a.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await a.getByLabel("Confirm password").fill("correct horse battery");
  await a.getByRole("button", { name: "Create room" }).last().click();
  await a.waitForFunction(() => document.querySelector(".luxe-app__room-title h1")?.textContent === "Board", null, { timeout: 20000 });
  await say(a, "Agenda for Thursday is in the doc.");
  await pair(a, "net-private-room");
  const code = (await a.locator(".luxe-app__share-code strong").textContent()).trim();

  await b.getByRole("button", { name: "Join with a code" }).click();
  await pair(b, "net-join-by-code");
  await b.getByLabel("Room code").fill(code);
  await b.getByRole("button", { name: "Join room" }).click();
  await b.waitForSelector("text=Board is private");
  await b.getByLabel("Password", { exact: true }).fill("wrong horse");
  await b.getByRole("button", { name: "Unlock room" }).click();
  await b.waitForSelector("text=That password isn't right.");
  await pair(b, "net-password-rejected");

  writeFileSync(join(OUT, "manifest.json"), `${JSON.stringify({ captured: new Date().toISOString(), viewport: { desktop: DESKTOP, mobile: MOBILE }, shots }, null, 2)}\n`);
  console.log(`wrote ${shots.length} pairs to ${OUT}`);
  if (violations.length) {
    console.error(`\n${violations.length} rule violation(s):\n  ${violations.join("\n  ")}`);
    process.exitCode = 1;
  } else console.log("Audit, both themes: every target ≥44×44, no horizontal scroll at 320px");
} finally {
  await browser?.close();
  for (const k of kids) {
    try {
      process.kill(-k.pid, "SIGTERM");
    } catch {}
  }
  writeFileSync(join(APP, "next-env.d.ts"), nextEnv);
  rmSync(join(APP, ".next-gallery"), { recursive: true, force: true });
  rmSync(persist, { recursive: true, force: true });
}
