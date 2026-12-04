/**
 * Shared e2e plumbing: start the PRODUCTION build (`next start`; build it first) on a free
 * local port, open a context in which every request that isn't for this server is blocked and
 * counted, and collect checks.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export function parseArgs(argv = process.argv.slice(2)) {
  return Object.fromEntries(argv.map((a) => a.replace(/^--/, "").split("=")).map(([k, v]) => [k, v ?? true]));
}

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

export async function startApp() {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const nextBin = createRequire(join(APP_DIR, "package.json")).resolve("next/dist/bin/next");
  const server = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: APP_DIR,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_CHAT_GATEWAY_URL: "" },
  });
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      if ((await fetch(origin)).ok) break;
    } catch {}
    if (Date.now() > deadline) {
      server.kill("SIGTERM");
      throw new Error(`next start did not come up\n${log}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return { origin, stop: () => server.kill("SIGTERM"), log: () => log };
}

/** A context where only `origin`, data: and blob: load. Everything else is aborted and recorded. */
export async function blockedContext(browser, origin, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
  const blocked = [];
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    blocked.push(url);
    return route.abort();
  });
  return { context, blocked };
}

export function watchConsole(page) {
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

export function checklist() {
  const checks = [];
  return {
    check(name, ok, detail = "") {
      checks.push({ name, ok: Boolean(ok) });
      console.log(`${ok ? "  ok  " : "  FAIL"} ${name}${detail ? ` · ${detail}` : ""}`);
    },
    finish() {
      const failed = checks.filter((c) => !c.ok).length;
      console.log(failed ? `\n${failed} check(s) FAILED` : `\nPASS (${checks.length} checks)`);
      return failed ? 1 : 0;
    },
  };
}
