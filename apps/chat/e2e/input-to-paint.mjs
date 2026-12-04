#!/usr/bin/env node
/**
 * Input-to-paint harness (directive R4, gate G11), against the PRODUCTION build in Chromium.
 *
 * It measures what a reader feels, which the engine bench (`bench:typelex`) can't:
 *   - typing: each keystroke's `input` event timeStamp → the next paint (rAF, then a message
 *     channel task, the standard "next paint" approximation);
 *   - paste: 500 characters inserted at once → next paint;
 *   - send: Enter keydown → the paint after the new message record is in the DOM;
 *   - hydration: navigation start → 200 message records painted, plus long tasks during load.
 * Event Timing entries of at least 50 ms and long tasks (≥ 50 ms) are counted throughout.
 *
 * One discarded warm-up load runs first. Every scenario runs in a 200-message room, with analysis on and off (the difference is
 * Typelex's share), at 1× and 4× CPU throttle. 4× is Chromium emulation, NOT a mobile device.
 * The §9 input-to-paint budget values aren't transcribed into this repository, so this reports
 * numbers only. G11 stays unverified until it runs on the named reference devices.
 *
 *   node e2e/input-to-paint.mjs [--quick] [--out=DIR]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { APP_DIR, blockedContext, parseArgs, startApp } from "./lib/app.mjs";

const args = parseArgs();
const quick = Boolean(args.quick);
const outDir = args.out ? resolve(String(args.out)) : null;
const HISTORY = 200;
const TYPED = "I’m not sad, but I’m so happy for you! The deployment window moved to 01:30 and it all works.".padEnd(120, " ok").slice(0, 120);
const PASTE = "I really love the restraint in this direction. ".repeat(11).slice(0, 500);
const REPS = quick ? { paste: 3, send: 3 } : { paste: 15, send: 15 };
const THROTTLES = quick ? [1] : [1, 4];

// Development texts only (directive smoke set, provenance in that file); cycled to 200.
const smoke = JSON.parse(readFileSync(join(APP_DIR, "../../packages/emotion-engine/fixtures/smoke.json"), "utf8")).items.map((i) => i.text).filter((t) => t.trim() && t.length <= 500);
const history = Array.from({ length: HISTORY }, (_, i) => ({
  id: `h${String(i).padStart(3, "0")}`,
  authorLabel: i % 2 ? "Mika Sato" : "Aoi Mercer",
  authorHandle: i % 2 ? "mika.01" : "aoi.signal",
  text: smoke[i % smoke.length],
  sentAt: 1_704_150_000_000 + i * 60_000,
  currentUser: false,
}));

/** Runs in the page before the app: seeds storage and installs the observers. */
function initScript({ roomsJson, analysisEnabled }) {
  if (!sessionStorage.getItem("seeded")) {
    localStorage.setItem("luxe-chat:rooms:v1", roomsJson);
    localStorage.setItem("luxe-chat:typelex:v1", JSON.stringify({ enabled: analysisEnabled, overrides: [] }));
    sessionStorage.setItem("seeded", "1");
  }
  const m = (window.__paint = { input: [], send: [], slowEvents: [], longTasks: [], pendingSend: null });
  const nextPaint = (t0, sink) =>
    requestAnimationFrame(() => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => sink.push(performance.now() - t0);
      ch.port2.postMessage(0);
    });
  document.addEventListener("input", (e) => nextPaint(e.timeStamp, m.input), true);
  document.addEventListener("keydown", (e) => e.key === "Enter" && !e.shiftKey && (m.pendingSend = e.timeStamp), true);
  new MutationObserver(() => {
    if (m.pendingSend !== null) {
      const t0 = m.pendingSend;
      m.pendingSend = null;
      nextPaint(t0, m.send);
    }
  }).observe(document, { childList: true, subtree: true });
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => m.slowEvents.push({ name: e.name, duration: e.duration }))).observe({ type: "event", durationThreshold: 16, buffered: true });
  } catch {}
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => m.longTasks.push(e.duration))).observe({ type: "longtask", buffered: true });
  } catch {}
}

const quantile = (xs, q) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)];
};
const summary = (xs) => ({ n: xs.length, p50: quantile(xs, 0.5), p95: quantile(xs, 0.95), max: xs.length ? Math.max(...xs) : null });
const r2 = (v) => (v === null ? null : Math.round(v * 100) / 100);

async function runCondition(browser, origin, { analysisEnabled, throttle }) {
  const { context, blocked } = await blockedContext(browser, origin);
  const roomsJson = JSON.stringify({ messagesByRoom: { "01": history }, draftsByRoom: { "01": "" } });
  await context.addInitScript(initScript, { roomsJson, analysisEnabled });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });

  // Hydration: navigation start → 200 records in the DOM and painted.
  await page.goto(origin, { waitUntil: "commit" });
  await page.waitForFunction((n) => document.querySelectorAll(".luxe-message").length >= n, HISTORY, { timeout: 60_000 });
  const hydrationMs = await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => setTimeout(() => res(performance.now()), 0))));
  await page.waitForLoadState("networkidle");
  const loadLongTasks = await page.evaluate(() => window.__paint.longTasks.splice(0));
  await page.evaluate(() => {
    window.__paint.input.length = 0;
    window.__paint.slowEvents.length = 0;
  });

  const composer = page.getByLabel("Message", { exact: true });
  const reading = await page.locator(".luxe-typelex-glance__emotion").textContent();

  // Typing.
  await composer.click();
  await composer.fill("");
  await page.evaluate(() => (window.__paint.input.length = 0));
  await page.keyboard.type(TYPED, { delay: 40 });
  await page.waitForTimeout(300);
  const typing = await page.evaluate(() => window.__paint.input.splice(0));

  // Paste.
  const paste = [];
  for (let i = 0; i < REPS.paste; i++) {
    await composer.fill("");
    await page.waitForTimeout(100);
    await page.evaluate(() => (window.__paint.input.length = 0));
    await page.keyboard.insertText(PASTE);
    await page.waitForTimeout(250);
    paste.push(...(await page.evaluate(() => window.__paint.input.splice(0))));
  }

  // Send.
  for (let i = 0; i < REPS.send; i++) {
    await composer.fill(`I’m so happy for you! (${i})`);
    await page.waitForTimeout(150);
    const before = await page.locator(".luxe-message").count();
    await page.keyboard.press("Enter");
    await page.waitForFunction((n) => document.querySelectorAll(".luxe-message").length === n + 1, before);
    await page.waitForTimeout(150);
  }
  const send = await page.evaluate(() => window.__paint.send.splice(0));
  const { slowEvents, longTasks } = await page.evaluate(() => ({ slowEvents: window.__paint.slowEvents.splice(0), longTasks: window.__paint.longTasks.splice(0) }));
  await context.close();
  return {
    analysisEnabled,
    cpuThrottle: throttle,
    glanceAfterLoad: reading,
    hydration: { ms: r2(hydrationMs), longTasks: loadLongTasks.length, longTaskMs: r2(loadLongTasks.reduce((a, b) => a + b, 0)) },
    typing: Object.fromEntries(Object.entries(summary(typing)).map(([k, v]) => [k, k === "n" ? v : r2(v)])),
    paste: Object.fromEntries(Object.entries(summary(paste)).map(([k, v]) => [k, k === "n" ? v : r2(v)])),
    send: Object.fromEntries(Object.entries(summary(send)).map(([k, v]) => [k, k === "n" ? v : r2(v)])),
    // Event Timing durations run to the next paint, so they snap to frame boundaries and nearly
    // every event clears the API's 16 ms minimum. Events of 50 ms or more are the meaningful count.
    eventsOver16: slowEvents.length,
    eventsOver50: slowEvents.filter((e) => e.duration >= 50).length,
    eventMaxMs: slowEvents.length ? Math.max(...slowEvents.map((e) => e.duration)) : 0,
    interactionLongTasks: longTasks.length,
    blockedRequests: blocked.length,
  };
}

const git = (a) => {
  try {
    return execFileSync("git", a, { cwd: APP_DIR, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
};

const app = await startApp();
let browser;
let exitCode = 0;
try {
  browser = await chromium.launch();
  const results = [];
  const order = [];
  // Warm-up, discarded: the first load after `next start` pays server and browser cache costs
  // that would otherwise land on whichever condition runs first.
  await runCondition(browser, app.origin, { analysisEnabled: true, throttle: 1 });
  // Alternate the order per throttle, so neither condition always runs first.
  THROTTLES.forEach((throttle, i) => order.push(...(i % 2 ? [false, true] : [true, false]).map((analysisEnabled) => ({ analysisEnabled, throttle }))));
  for (const c of order) results.push(await runCondition(browser, app.origin, c));
  results.sort((a, b) => a.cpuThrottle - b.cpuThrottle || Number(b.analysisEnabled) - Number(a.analysisEnabled));
  const report = {
    schema: "luxe.input-to-paint/1",
    manifest: {
      git: { sha: git(["rev-parse", "HEAD"]), dirty: (git(["status", "--porcelain", "--", "../../apps", "../../packages"]) ?? "").length > 0 },
      browser: `chromium ${browser.version()}`,
      node: process.versions.node,
      platform: `${platform()} ${release()} ${arch()}`,
      cpu: `${cpus()[0]?.model ?? "unknown"} ×${cpus().length}`,
      totalMemGiB: Math.round((totalmem() / 2 ** 30) * 10) / 10,
      quick,
      history: HISTORY,
      typedChars: TYPED.length,
      pasteChars: PASTE.length,
      reps: REPS,
      build: "next start (production build)",
    },
    note: "Scale only: one headless Chromium on one shared machine. 4× is CPU-throttle emulation, not a device. The §9 input-to-paint budgets aren't in this repository, so there is no pass/fail. G11 stays unverified.",
    results,
  };
  const row = (r) =>
    `| ${r.analysisEnabled ? "on" : "off"} | ${r.cpuThrottle}× | ${r.typing.p50} / ${r.typing.p95} / ${r.typing.max} | ${r.paste.p50} / ${r.paste.p95} / ${r.paste.max} | ${r.send.p50} / ${r.send.p95} / ${r.send.max} | ${r.hydration.ms} | ${r.hydration.longTasks} (${r.hydration.longTaskMs} ms) | ${r.eventsOver50} (max ${r.eventMaxMs}) | ${r.interactionLongTasks} |`;
  const md = [
    `# Input-to-paint · ${report.manifest.browser}`,
    "",
    `Git ${report.manifest.git.sha?.slice(0, 10)}${report.manifest.git.dirty ? " (dirty)" : ""} · ${report.manifest.platform} · ${report.manifest.cpu} · production build · ${HISTORY}-message room. ${report.note}`,
    "",
    `Typing: ${TYPED.length} keystrokes, 40 ms apart. Paste: ${PASTE.length} characters × ${REPS.paste}. Send: ${REPS.send} sends. All times in ms, p50 / p95 / max.`,
    "",
    "| Analysis | CPU | Typing (input → paint) | Paste (input → paint) | Send (Enter → record painted) | Hydration to 200 records | Load long tasks | Events ≥50 ms (max) | Interaction long tasks |",
    "|---|---|---|---|---|---:|---|---:|---:|",
    ...results.map(row),
    "",
    `Blocked external requests: ${results.reduce((a, r) => a + r.blockedRequests, 0)}.`,
  ].join("\n");
  console.log(md);
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    const stem = `input-to-paint-${new Date().toISOString().slice(0, 10)}-chromium${browser.version().split(".")[0]}`;
    writeFileSync(join(outDir, `${stem}.json`), `${JSON.stringify(report, null, 2)}\n`);
    writeFileSync(join(outDir, `${stem}.md`), `${md}\n`);
    console.log(`\nwrote ${join(outDir, stem)}.{json,md}`);
  }
  if (results.some((r) => r.blockedRequests > 0 || r.typing.n < TYPED.length * 0.9 || r.send.n !== REPS.send)) {
    console.error("harness integrity check failed (blocked requests, or missing samples)");
    exitCode = 1;
  }
} catch (e) {
  console.error(e);
  exitCode = 1;
} finally {
  await browser?.close();
  app.stop();
}
process.exit(exitCode);
