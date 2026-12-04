#!/usr/bin/env node
/**
 * Typelex Slice 4 controls, end to end in a real browser (directive R5, R6):
 *   - the local off switch: no reading anywhere, persisted across reloads, reversible;
 *   - a per-message override: labelled "your override", the original reading and trace kept,
 *     persisted, and removable;
 *   - IME composition: the reading pauses on the committed text and resumes on commit;
 *   - nothing Typelex-shaped in the room history storage, and no request leaves the server.
 *
 * Runs against the PRODUCTION build (`next start`; build it first). Every non-origin request
 * is blocked and counted, and the page is offline except while reloading.
 *
 *   node e2e/typelex-controls.e2e.mjs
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
  const consoleErrors = watchConsole(page);
  const reload = async () => {
    await context.setOffline(false);
    await page.reload({ waitUntil: "networkidle" });
    await context.setOffline(true);
  };
  const text = async (selector) => ((await page.locator(selector).first().textContent()) ?? "").replace(/\s+/g, " ").trim();
  const waitText = (selector, expected) =>
    page.waitForFunction(([s, e]) => (document.querySelector(s)?.textContent ?? "").includes(e), [selector, expected], { timeout: 5000 });
  const messageFooters = () => page.locator(".luxe-message footer").allTextContents();

  await page.goto(app.origin, { waitUntil: "networkidle" });
  await context.setOffline(true);
  const glance = ".luxe-typelex-glance__emotion";

  // --- Off switch -------------------------------------------------------------------------
  check("analysis starts on, with message readings", (await messageFooters()).some((f) => f.includes("Withheld · negated")));
  await page.getByRole("button", { name: "Turn analysis off" }).click();
  await waitText(glance, "Analysis off");
  check("turning analysis off says so in the Glance", (await text(glance)) === "Analysis off");
  check("every message says “Analysis off”", (await messageFooters()).every((f) => f.includes("Analysis off")), JSON.stringify(await messageFooters()));
  check("messages offer no inspect control while off", (await page.locator(".luxe-message__emotion-trigger").count()) === 0);
  check("the inspector control is gone while off", (await page.getByRole("button", { name: "Show analysis" }).count()) === 0);
  check("with analysis off the composer makes no analysis claim", !((await text(".luxe-composer__meta")) ?? "").includes("Analyzed"));
  await reload();
  check("the off switch persists across a reload", (await text(glance)) === "Analysis off");
  await page.getByRole("button", { name: "Turn analysis on" }).click();
  await waitText(".luxe-message:nth-of-type(2) footer", "Withheld · negated");
  check("turning analysis back on restores the readings", (await messageFooters())[1]?.includes("Withheld · negated"), (await messageFooters())[1]);

  // --- Override ---------------------------------------------------------------------------
  await page.locator(".luxe-message").nth(1).locator(".luxe-message__emotion-trigger").click();
  const select = page.getByLabel("Override the reading of Message 02");
  await select.selectOption("joy");
  await waitText(".luxe-message:nth-of-type(2) footer", "your override");
  check("the overridden message is labelled “your override” in words", (await messageFooters())[1]?.includes("Joy · your override"), (await messageFooters())[1]);
  check("the Glance shows the override with the same label", (await text(glance)) === "Joy · your override");
  check("the inspector still shows the original Typelex reading", (await text(".luxe-emotion-meter__reading strong")).includes("Withheld · negated"), await text(".luxe-emotion-meter__reading strong"));
  await page.getByRole("button", { name: /Full evidence trace/ }).click();
  check("the original trace is kept (negation row present)", (await page.locator(".luxe-trace-list__row", { hasText: /^\s*\d+\s*not/ }).count()) === 1);
  check("the override panel names the original reading", (await text(".luxe-typelex-override__note")).includes("Typelex read “Withheld · negated”"));
  await reload();
  check("the override persists across a reload", (await messageFooters())[1]?.includes("Joy · your override"), (await messageFooters())[1]);
  await page.locator(".luxe-message").nth(1).locator(".luxe-message__emotion-trigger").click();
  await page.getByRole("button", { name: "Remove override" }).click();
  await waitText(".luxe-message:nth-of-type(2) footer", "Withheld · negated");
  check("“Remove override” restores the Typelex reading", (await messageFooters())[1]?.includes("Withheld · negated") && !(await messageFooters())[1]?.includes("override"));
  await page.getByRole("button", { name: "Back to draft" }).click();

  // --- Storage boundary -------------------------------------------------------------------
  await page.locator(".luxe-message").nth(0).locator(".luxe-message__emotion-trigger").click();
  await page.getByLabel("Override the reading of Message 01").selectOption("sadness");
  const storage = await page.evaluate(() => ({ rooms: localStorage.getItem("luxe-chat:rooms:v1") ?? "", prefs: localStorage.getItem("luxe-chat:typelex:v1") ?? "" }));
  check("room history storage holds no reading, analysis, or override", !/emotion|decision|confidence|intensity|evidence|override|sadness/i.test(storage.rooms));
  const prefs = JSON.parse(storage.prefs || "{}");
  check("preferences hold only the switch and override choices", JSON.stringify(Object.keys(prefs).sort()) === '["enabled","overrides"]' && prefs.overrides.every((p) => p.length === 2), storage.prefs);
  await page.getByRole("button", { name: "Remove override" }).click();
  await page.getByRole("button", { name: "Back to draft" }).click();

  // --- IME composition --------------------------------------------------------------------
  const composer = page.getByLabel("Message", { exact: true });
  await composer.fill("I’m sad");
  await waitText(glance, "Sadness");
  await composer.focus();
  await page.keyboard.press("ControlOrMeta+a");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "I’m happy", selectionStart: 9, selectionEnd: 9 });
  await waitText(".luxe-composer__emotion", "Analysis paused while composing");
  check("during composition the textarea shows the composing text", (await composer.inputValue()) === "I’m happy", await composer.inputValue());
  check("during composition the reading stays on the committed text", (await text(glance)) === "Sadness" && (await text(".luxe-composer__emotion")) === "Analysis paused while composing", await text(".luxe-composer__emotion"));
  await cdp.send("Input.insertText", { text: "I’m happy" });
  await waitText(glance, "Joy");
  check("committing the composition analyzes the committed text", (await text(glance)) === "Joy" && (await page.locator(".luxe-composer__emotion").count()) === 0);

  check("no request left the local server", blocked.length === 0, blocked.join(", "));
  check("no console errors", consoleErrors.length === 0, consoleErrors.join(" | "));
} catch (e) {
  check("run completed without exceptions", false, String(e && e.message));
} finally {
  await browser?.close();
  app.stop();
}
process.exit(finish());
