#!/usr/bin/env node
/**
 * Typelex Slice 2 exit check, end to end in a real browser (directive §10):
 *
 *   "edit 'I’m sad' into 'I’m not sad', receive a withheld reading, click 'not', inspect its
 *    scope and send the original text while offline in the local demo."
 *
 * It runs against the PRODUCTION build (`next start`; build it first). Every request that isn't
 * for this local server is blocked and counted, and the page goes offline after loading. The
 * run fails on any assertion, on any external request attempt, or on a console error.
 *
 *   node e2e/typelex-negation.e2e.mjs [--screenshot=PATH]
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));

const port = await new Promise((res, rej) => {
  const s = createServer();
  s.once("error", rej);
  s.listen(0, "127.0.0.1", () => {
    const { port: p } = s.address();
    s.close(() => res(p));
  });
});
const origin = `http://127.0.0.1:${port}`;

const nextBin = createRequire(join(APP_DIR, "package.json")).resolve("next/dist/bin/next");
const server = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: APP_DIR,
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_CHAT_GATEWAY_URL: "" },
});
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

const checks = [];
const check = (name, ok, detail = "") => {
  checks.push({ name, ok });
  console.log(`${ok ? "  ok  " : "  FAIL"} ${name}${detail ? ` · ${detail}` : ""}`);
};

let browser;
try {
  // Wait for the server.
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      if ((await fetch(origin)).ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error(`next start did not come up\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 250));
  }

  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const blocked = [];
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    blocked.push(url);
    return route.abort();
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(String(e)));

  await page.goto(origin, { waitUntil: "networkidle" });
  await context.setOffline(true); // everything after this point is offline
  const composer = page.getByLabel("Message", { exact: true });
  const glance = page.locator(".luxe-typelex-glance__emotion");

  await composer.fill("I’m sad");
  await page.waitForFunction(() => document.querySelector(".luxe-typelex-glance__emotion")?.textContent === "Sadness");
  check("“I’m sad” reads Sadness", (await glance.textContent()) === "Sadness");

  await composer.fill("I’m not sad");
  await page.waitForFunction(() => document.querySelector(".luxe-typelex-glance__emotion")?.textContent === "Withheld · negated");
  check("editing to “I’m not sad” withholds the reading", (await glance.textContent()) === "Withheld · negated");
  check("the reading appears once, in the Glance row, not repeated under the composer", (await page.locator(".luxe-composer__emotion").count()) === 0);

  await page.getByRole("button", { name: "Show analysis" }).click();
  await page.getByRole("button", { name: /Full evidence trace/ }).click();
  const rowNot = page.locator(".luxe-trace-list__row", { hasText: /^\s*\d+\s*not/ });
  check("the trace lists the negation as its own row", (await rowNot.count()) === 1, (await rowNot.textContent())?.replace(/\s+/g, " ").trim());
  await rowNot.click();

  const marks = await page.locator(".luxe-evidence-excerpt mark").evaluateAll((els) => els.map((e) => [e.textContent, e.getAttribute("data-role")]));
  check("selecting “not” marks “not” as selected and “sad” as the cue it suppresses", JSON.stringify(marks) === JSON.stringify([["not", "selected"], ["sad", "anchor"]]), JSON.stringify(marks));
  const explanation = (await page.locator(".luxe-evidence-explanation").textContent()) ?? "";
  check("the explanation names the scope in words", explanation.includes("“not” negates “sad”"), explanation);
  const excerptName = (await page.locator(".luxe-evidence-excerpt").getAttribute("aria-label")) ?? "";
  check("the highlight roles are in the accessible name, not only in color", excerptName.includes("“sad” (cue)") && excerptName.includes("“not” (selected)"), excerptName);

  if (args.screenshot) await page.screenshot({ path: resolve(args.screenshot), fullPage: false });

  const before = await page.locator(".luxe-message").count();
  await composer.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction((n) => document.querySelectorAll(".luxe-message").length === n + 1, before);
  const last = page.locator(".luxe-message").last();
  check("Send works offline and keeps the original text", ((await last.locator("p").textContent()) ?? "") === "I’m not sad");
  check("the sent message carries the same withheld label", ((await last.locator("footer").textContent()) ?? "").includes("Withheld · negated"));
  check("the draft is cleared after sending", (await composer.inputValue()) === "");

  check("no request left the local server", blocked.length === 0, blocked.join(", "));
  check("no console errors", consoleErrors.length === 0, consoleErrors.join(" | "));
} catch (e) {
  check(`run completed without exceptions`, false, String(e && e.message));
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}

const failed = checks.filter((c) => !c.ok).length;
console.log(failed ? `\n${failed} check(s) FAILED` : `\nPASS (${checks.length} checks)`);
process.exit(failed ? 1 : 0);
