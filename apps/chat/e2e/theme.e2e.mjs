#!/usr/bin/env node
/**
 * Theme selection end to end (production build, network blocked): Luxe Quiet is the default;
 * choosing Luxe Classic applies it at once, persists, and is applied again before the first paint
 * after a reload, with no flash of Quiet; switching back restores Quiet. Also checks both
 * themes keep every interactive target at 44×44 or more (DESIGN_STANDARDS §6.3).
 *
 *   node e2e/theme.e2e.mjs
 */
import { chromium } from "playwright";
import { blockedContext, checklist, startApp, watchConsole } from "./lib/app.mjs";

const { check, finish } = checklist();
const app = await startApp();
let browser;
try {
  browser = await chromium.launch();
  const { context, blocked } = await blockedContext(browser, app.origin);
  const page = await context.newPage();
  const errors = watchConsole(page);
  const themeAttr = () => page.evaluate(() => document.documentElement.dataset.luxeTheme ?? "classic");
  const smallTargets = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("button, input:not([type=hidden]), select, textarea, label:has(input)")]
        .filter((el) => el.offsetParent !== null && !(el.tagName === "INPUT" && el.closest("label")))
        .map((el) => {
          const r = el.getBoundingClientRect();
          const a = getComputedStyle(el, "::after");
          const hit = a.content !== "none" && a.position === "absolute" ? [parseFloat(a.width) || 0, parseFloat(a.height) || 0] : [0, 0];
          return [Math.max(r.width, hit[0]), Math.max(r.height, hit[1]), (el.textContent || el.tagName).trim().slice(0, 30)];
        })
        .filter(([w, h]) => w < 44 || h < 44),
    );

  await page.goto(app.origin, { waitUntil: "networkidle" });
  const kickerTransform = () => page.locator(".luxe-app__sidebar .luxe-kicker").first().evaluate((el) => getComputedStyle(el).textTransform);
  check("Luxe Quiet is the default", (await themeAttr()) === "quiet");
  check("the selector shows Luxe Quiet chosen", await page.getByLabel(/Luxe Quiet/).isChecked());
  check("Quiet labels are sentence case (no uppercase transform)", (await kickerTransform()) === "none", await kickerTransform());
  check("Quiet keeps every target at 44×44 or more", (await smallTargets()).length === 0, JSON.stringify(await smallTargets()));

  await page.getByText("Luxe Classic", { exact: true }).click();
  check("choosing Luxe Classic applies it at once", (await themeAttr()) === "classic");
  check("Classic labels are uppercase", (await kickerTransform()) === "uppercase", await kickerTransform());
  check("Classic keeps every target at 44×44 or more", (await smallTargets()).length === 0, JSON.stringify(await smallTargets()));

  // The boot script must set the attribute before any stylesheet applies: read it from a
  // script that runs as early as the page allows, before hydration.
  await context.addInitScript(() => {
    document.addEventListener("readystatechange", () => {
      if (document.readyState === "interactive") window.__themeAtInteractive = document.documentElement.dataset.luxeTheme ?? "classic";
    });
  });
  await page.reload({ waitUntil: "networkidle" });
  check("Classic persists across a reload", (await themeAttr()) === "classic" && (await page.getByLabel(/Luxe Classic/).isChecked()));
  check("Classic is applied before the page is interactive (no flash of Quiet)", (await page.evaluate(() => window.__themeAtInteractive)) === "classic");

  await page.getByText("Luxe Quiet", { exact: true }).click();
  check("switching back restores Luxe Quiet", (await themeAttr()) === "quiet");
  await page.reload({ waitUntil: "networkidle" });
  check("Quiet persists across a reload", (await themeAttr()) === "quiet");

  check("no request left the local server", blocked.length === 0, blocked.join(", "));
  check("no console errors (including hydration warnings)", errors.length === 0, errors.join(" | ").slice(0, 600));
} catch (e) {
  check("run completed without exceptions", false, String(e && e.message));
} finally {
  await browser?.close();
  app.stop();
}
process.exit(finish());
