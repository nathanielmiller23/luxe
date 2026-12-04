#!/usr/bin/env node
/**
 * DESIGN_STANDARDS §10.7 and §6.10: the app at 320, 768, and 1280 CSS pixels, and at 200%
 * browser zoom (a 1280px window at 200% lays out at 640 CSS pixels with a device scale of 2), in
 * both themes. Checks, for each:
 *   - no horizontal scrolling;
 *   - no clipped required content: no text container cut off without an ellipsis;
 *   - every interactive target at least 44×44 (its box, or a positioned ::after hit area);
 *   - the reading order: room, messages, composer, then analysis (§4.7).
 * Saves a screenshot of each to docs/images/gallery-20261201-layouts/ and exits 1 on a failure.
 *
 * Uses the production build in local mode (`npm run build` first).
 *
 *   node apps/chat/scripts/layout-check.mjs
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");
const APP = join(ROOT, "apps/chat");
const OUT = join(ROOT, "docs/images/gallery-20261201-layouts");
const require = createRequire(join(APP, "package.json"));
const { chromium } = require("playwright");
const nextBin = require.resolve("next/dist/bin/next");
mkdirSync(OUT, { recursive: true });

const PORT = 3207;
const BASE = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT)], { cwd: APP, detached: true, stdio: "ignore", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_CHAT_GATEWAY_URL: "" } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 120; i++) {
  try {
    if ((await fetch(BASE)).status === 200) break;
  } catch {}
  await sleep(500);
}

const LAYOUTS = [
  { name: "320", viewport: { width: 320, height: 720 }, scale: 1 },
  { name: "768", viewport: { width: 768, height: 1024 }, scale: 1 },
  { name: "1280", viewport: { width: 1280, height: 900 }, scale: 1 },
  { name: "zoom-200", viewport: { width: 640, height: 450 }, scale: 2 },
];

function audit() {
  const problems = [];
  const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (overflow > 0) problems.push(`scrolls horizontally by ${overflow}px`);
  for (const el of document.querySelectorAll("body *")) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || el.closest("[hidden], .luxe-visually-hidden")) continue;
    const clipsX = /hidden|clip/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
    const clipsY = /hidden|clip/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
    if ((clipsX && cs.textOverflow !== "ellipsis") || clipsY) {
      if (el.textContent.trim()) problems.push(`clipped: ${el.className || el.tagName} "${el.textContent.trim().slice(0, 30)}"`);
    }
  }
  for (const el of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, label:has(input)")) {
    if (el.offsetParent === null || getComputedStyle(el).visibility === "hidden") continue;
    if (el.tagName === "INPUT" && el.closest("label")) continue;
    const r = el.getBoundingClientRect();
    const after = getComputedStyle(el, "::after");
    const hit = after.content !== "none" && after.position === "absolute" ? { w: parseFloat(after.width) || 0, h: parseFloat(after.height) || 0 } : { w: 0, h: 0 };
    const w = Math.max(r.width, hit.w);
    const h = Math.max(r.height, hit.h);
    if (w < 44 || h < 44) problems.push(`target "${(el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 30)}" is ${Math.round(w)}×${Math.round(h)}`);
  }
  // §10.8: the sticky composer leaves room to read, and a message scrolled to the top of the
  // screen isn't covered by it.
  const composer = document.querySelector(".luxe-app__composer");
  if (composer && getComputedStyle(composer).position === "sticky" && composer.getBoundingClientRect().height > innerHeight * 0.6) {
    problems.push(`the sticky composer takes ${Math.round((composer.getBoundingClientRect().height / innerHeight) * 100)}% of the screen`);
  }
  for (const m of document.querySelectorAll(".luxe-message")) {
    m.scrollIntoView({ block: "start" });
    const r = m.getBoundingClientRect();
    const hitEl = document.elementFromPoint(r.left + Math.min(r.width / 2, 120), r.top + Math.min(r.height / 2, 24));
    if (hitEl && !m.contains(hitEl)) problems.push(`message "${m.querySelector("p")?.textContent?.slice(0, 24)}" is covered by ${hitEl.className || hitEl.tagName}`);
  }
  window.scrollTo(0, 0);
  // Reading order, in the DOM (what assistive technology reads): room title, messages, composer, analysis.
  const order = ["h1", ".luxe-message", ".luxe-composer", ".luxe-app__inspector"].map((s) => document.querySelector(s));
  const present = order.filter(Boolean);
  for (let i = 1; i < present.length; i++) {
    if (!(present[i - 1].compareDocumentPosition(present[i]) & Node.DOCUMENT_POSITION_FOLLOWING)) problems.push("reading order: room, messages, composer, analysis is broken");
  }
  return problems;
}

const failures = [];
let checks = 0;
const browser = await chromium.launch();
try {
  for (const layout of LAYOUTS) {
    for (const theme of ["classic", "quiet"]) {
      const context = await browser.newContext({ viewport: layout.viewport, deviceScaleFactor: layout.scale });
      await context.addInitScript((t) => localStorage.setItem("luxe-chat:theme:v2", t), theme);
      const page = await context.newPage();
      await page.goto(BASE, { waitUntil: "networkidle" });
      for (const view of ["conversation", "analysis"]) {
        if (view === "analysis") {
          await page.locator(".luxe-message").nth(1).locator(".luxe-message__emotion-trigger").click();
          await sleep(200);
        }
        const problems = await page.evaluate(audit);
        checks++;
        for (const p of problems) failures.push(`${layout.name} ${theme} ${view}: ${p}`);
        await page.screenshot({ path: join(OUT, `${view}-${layout.name}-${theme}.png`), fullPage: true });
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {}
}
console.log(`${checks} layouts checked (320, 768, 1280, 200% zoom × 2 themes × conversation and analysis)`);
if (failures.length) {
  console.log(`\n${failures.length} problem(s):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("No horizontal scroll, no clipped content, every target at least 44×44, reading order intact.");
