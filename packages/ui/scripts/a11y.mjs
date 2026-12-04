#!/usr/bin/env node
/**
 * Automated accessibility check for every Storybook story, in both themes (Luxe Classic and Luxe
 * Quiet): axe-core's WCAG 2.0/2.1/2.2 A and AA rules, plus the 44×44 target rule from
 * DESIGN_STANDARDS §6.3. Exits 1 on any violation.
 *
 *   npm run build-storybook && npm run a11y
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const STATIC = resolve(HERE, "../storybook-static");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const axeSource = await readFile(require.resolve("axe-core/axe.min.js"), "utf8");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  try {
    const body = await readFile(join(STATIC, path === "/" ? "index.html" : path));
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const index = JSON.parse(await readFile(join(STATIC, "index.json"), "utf8"));
const stories = Object.values(index.entries).filter((e) => e.type === "story");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const failures = [];
let checked = 0;

for (const story of stories) {
  for (const theme of ["classic", "quiet"]) {
    await page.goto(`${base}/iframe.html?id=${story.id}&viewMode=story&globals=theme:${theme}`);
    await page.waitForSelector("#storybook-root > *", { timeout: 15_000 });
    await page.waitForTimeout(150);
    await page.addScriptTag({ content: axeSource });
    const result = await page.evaluate(async () => {
      // The story canvas fills the viewport, so axe sees what a user sees.
      const r = await window.axe.run(document.querySelector("#storybook-root"), {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        resultTypes: ["violations"],
      });
      const small = [...document.querySelectorAll("#storybook-root button, #storybook-root input:not([type=hidden]), #storybook-root select, #storybook-root textarea, #storybook-root a[href]")]
        .filter((el) => {
          const b = el.getBoundingClientRect();
          if (b.width === 0 && b.height === 0) return false;
          // A radio or checkbox inside a label: the label is the target.
          const target = el.matches("input[type=radio], input[type=checkbox]") ? el.closest("label") ?? el : el;
          const t = target.getBoundingClientRect();
          // A positioned ::after can extend the hit area (the message reading does this).
          const after = getComputedStyle(target, "::after");
          const hit = after.content !== "none" && after.position === "absolute" ? { w: parseFloat(after.width) || 0, h: parseFloat(after.height) || 0 } : { w: 0, h: 0 };
          return Math.max(t.width, hit.w) < 44 || Math.max(t.height, hit.h) < 44;
        })
        .map((el) => `${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 24)}"`);
      return { violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) })), small };
    });
    checked++;
    for (const v of result.violations) failures.push(`${story.id} [${theme}] ${v.id} (${v.impact}): ${v.nodes.join(" | ")}`);
    if (result.small.length) failures.push(`${story.id} [${theme}] target under 44×44: ${result.small.join(", ")}`);
  }
}

await browser.close();
server.close();
console.log(`${checked} story renders checked (${stories.length} stories × 2 themes)`);
if (failures.length) {
  console.log(`\n${failures.length} problem(s):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log("No axe violations (WCAG 2.2 A/AA rules) and every target is at least 44×44.");
