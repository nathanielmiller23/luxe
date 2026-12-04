#!/usr/bin/env node
/**
 * The README screenshots: the local demo (production build, `npm run build` first) with Comic
 * faces on, at 1440×1480 so the whole seeded conversation shows.
 *   - Luxe Classic, analysis open on message 05 with its full trace: the quoted “furious” is
 *     excluded and only the speaker's own “worried” counts.
 *   - Luxe Quiet, the conversation alone.
 *
 *   node apps/chat/scripts/readme-shots.mjs
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");
const APP = join(ROOT, "apps/chat");
const OUT = join(ROOT, "docs/images/readme");
const require = createRequire(join(APP, "package.json"));
const { chromium } = require("playwright");
const nextBin = require.resolve("next/dist/bin/next");
mkdirSync(OUT, { recursive: true });

const PORT = 3209;
const BASE = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT)], { cwd: APP, detached: true, stdio: "ignore", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_CHAT_GATEWAY_URL: "" } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 120; i++) {
  try {
    if ((await fetch(BASE)).status === 200) break;
  } catch {}
  await sleep(500);
}

const browser = await chromium.launch();
try {
  for (const theme of ["classic", "quiet"]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1480 } });
    await context.addInitScript((t) => {
      localStorage.setItem("luxe-chat:theme:v2", t);
      localStorage.setItem("luxe-chat:faces:v1", "on");
    }, theme);
    const page = await context.newPage();
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.waitForSelector(".luxe-comic-face");
    if (theme === "classic") {
      await page.locator(".luxe-message").nth(4).locator(".luxe-message__emotion-trigger").click();
      await page.getByRole("button", { name: /Full evidence trace/ }).click();
      await page.locator(".luxe-trace-list__row", { hasText: "furious" }).click();
    }
    await sleep(300);
    await page.screenshot({ path: join(OUT, `luxe-${theme}.png`) });
    await context.close();
  }
} finally {
  await browser.close();
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {}
}
console.log(`wrote ${OUT}/luxe-classic.png and luxe-quiet.png`);
