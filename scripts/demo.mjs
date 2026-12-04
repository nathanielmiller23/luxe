#!/usr/bin/env node
/**
 * Starts the full local demo in one command: the chat server (the Cloudflare Worker, run
 * locally by `wrangler dev`, no Cloudflare account needed) and the chat app (`next dev`) wired
 * to it. Rooms, passwords, presence, and typing all work between browser windows on this
 * machine. Ctrl-C stops both.
 *
 *   npm run demo
 *
 * Ports: the app on 3000 and the server on 8787. Override with LUXE_APP_PORT and
 * LUXE_WORKER_PORT. Messages persist in apps/worker/.wrangler/state between runs.
 *
 * On the first run it creates apps/worker/.dev.vars from .dev.vars.example, with a random
 * JOIN_TOKEN_SECRET for this machine.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP_DIR = join(ROOT, "apps/chat");
const WORKER_DIR = join(ROOT, "apps/worker");
const appPort = Number(process.env.LUXE_APP_PORT ?? 3000);
const workerPort = Number(process.env.LUXE_WORKER_PORT ?? 8787);
const gateway = `http://127.0.0.1:${workerPort}`;
const appUrl = `http://localhost:${appPort}`;
// Both spellings of the app's origin, so either URL works in the browser.
const allowedOrigins = `http://localhost:${appPort},http://127.0.0.1:${appPort}`;

if (!existsSync(join(ROOT, "node_modules"))) {
  console.error("Dependencies aren't installed. Run `npm install` first, then `npm run demo`.");
  process.exit(1);
}

// `next dev` rewrites this tracked file to point at its dev types; put it back on exit so the
// demo leaves the working tree clean.
const nextEnvPath = join(APP_DIR, "next-env.d.ts");
const nextEnv = existsSync(nextEnvPath) ? readFileSync(nextEnvPath, "utf8") : null;

const devVars = join(WORKER_DIR, ".dev.vars");
if (!existsSync(devVars)) {
  copyFileSync(join(WORKER_DIR, ".dev.vars.example"), devVars);
  const secret = randomBytes(24).toString("hex");
  writeFileSync(devVars, readFileSync(devVars, "utf8").replace(/^JOIN_TOKEN_SECRET=.*$/m, `JOIN_TOKEN_SECRET=${secret}`));
  console.log("Created apps/worker/.dev.vars with a random local secret.");
}

const children = [];
function start(name, cmd, args, options) {
  const child = spawn(cmd, args, { ...options, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
  let log = "";
  const keep = (d) => {
    log = (log + d).slice(-20_000);
    if (process.env.LUXE_DEMO_VERBOSE) process.stdout.write(`[${name}] ${d}`);
  };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  child.on("exit", (code) => {
    if (stopping) return;
    console.error(`\nThe ${name} stopped (exit ${code}). Its last output:\n${log.slice(-3000)}`);
    shutdown(1);
  });
  children.push(child);
  return child;
}

let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    try {
      if (process.platform === "win32") child.kill();
      else process.kill(-child.pid, "SIGTERM");
    } catch {
      // Already gone.
    }
  }
  setTimeout(() => {
    if (nextEnv !== null) writeFileSync(nextEnvPath, nextEnv);
    process.exit(code);
  }, 500);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

async function waitFor(url, ok, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !stopping) {
    try {
      if (ok((await fetch(url)).status)) return true;
    } catch {
      // Not up yet.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

console.log("Starting the chat server…");
start("chat server", "npx", ["wrangler", "dev", "--ip", "127.0.0.1", "--port", String(workerPort), "--var", `ALLOWED_ORIGINS:${allowedOrigins}`], {
  cwd: WORKER_DIR,
  env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
});
if (!(await waitFor(`${gateway}/rooms`, (s) => s === 200, 120_000))) {
  console.error(`The chat server didn't answer on ${gateway} within 2 minutes. Run with LUXE_DEMO_VERBOSE=1 to see its output.`);
  shutdown(1);
} else {
  console.log("Starting the chat app…");
  const nextBin = createRequire(join(APP_DIR, "package.json")).resolve("next/dist/bin/next");
  start("chat app", process.execPath, [nextBin, "dev", "-p", String(appPort)], {
    cwd: APP_DIR,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_CHAT_GATEWAY_URL: gateway },
  });
  // The first request compiles the page, so allow for it.
  if (!(await waitFor(appUrl, (s) => s === 200, 180_000))) {
    console.error(`The chat app didn't answer on ${appUrl} within 3 minutes. Run with LUXE_DEMO_VERBOSE=1 to see its output.`);
    shutdown(1);
  } else {
    console.log(`
Luxe Chat is running.

  App:          ${appUrl}
  Chat server:  ${gateway}

Open the app in two windows, one of them private (incognito), to chat as two people.
Press Ctrl-C to stop.`);
  }
}
