#!/usr/bin/env node
/**
 * Generates src/comicFaces.ts from Microsoft Comic Chat's emotion-wheel faces
 * (docs/img/faces/*.png in https://github.com/microsoft/comic-chat, MIT License,
 * Copyright (c) Microsoft Corporation; characters illustrated by Jim Woodring).
 *
 * Each 20×26 grayscale PNG becomes SVG paths on a 20×26 grid, one unit per source pixel:
 *   - `ink`: the line work, as INK_LEVELS paths of increasing opacity (the original is
 *     anti-aliased), so a theme can draw it in any color;
 *   - `fill`: the face itself (everything inside the outline), so it can be filled or left open.
 * The flat gray background (value 210, found by flood fill from the edges) becomes transparent.
 * Edge pixels next to that background take their opacity against the gray, interior pixels
 * against the white face, so nothing gains a halo. No pixel is moved or redrawn.
 *
 *   node packages/ui/scripts/comic-faces.mjs /path/to/comic-chat
 *   node packages/ui/scripts/comic-faces.mjs /path/to/comic-chat --check
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, "../src/comicFaces.ts");
const source = process.argv[2];
if (!source) {
  console.error("Usage: comic-faces.mjs <path to a microsoft/comic-chat clone> [--check]");
  process.exit(2);
}
const FACES = ["neu", "hap", "laf", "coy", "sad", "ang", "sho"];

/** Minimal PNG decoder: 8-bit (or lower) palette images, non-interlaced. */
function decode(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");
  let off = 8, width = 0, height = 0, depth = 0, type = 0, interlace = 0, palette = null;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const kind = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (kind === "IHDR") ({ width, height, depth, type, interlace } = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], type: data[9], interlace: data[12] });
    else if (kind === "PLTE") palette = data;
    else if (kind === "IDAT") idat.push(data);
    off += 12 + len;
  }
  if (type !== 3 || interlace !== 0) throw new Error(`unsupported PNG (type ${type}, interlace ${interlace})`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = Math.ceil((width * depth) / 8);
  const rows = [];
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i > 0 ? line[i - 1] : 0, b = prev[i], c = i > 0 ? prev[i - 1] : 0;
      if (filter === 1) line[i] = (line[i] + a) & 255;
      else if (filter === 2) line[i] = (line[i] + b) & 255;
      else if (filter === 3) line[i] = (line[i] + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        line[i] = (line[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    }
    const px = [];
    for (let x = 0; x < width; x++) {
      const bit = x * depth;
      const index = (line[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
      px.push([palette[index * 3], palette[index * 3 + 1], palette[index * 3 + 2]]);
    }
    rows.push(px);
    prev = line;
  }
  return { width, height, rows };
}

/** One "M x y h n v1 h -n z" run per horizontal stretch of matching pixels. */
function path(rows, match) {
  let d = "";
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      if (!match(row[x])) {
        x++;
        continue;
      }
      let end = x;
      while (end < row.length && match(row[end])) end++;
      d += `M${x} ${y}h${end - x}v1h${x - end}z`;
      x = end;
    }
  });
  return d;
}

const INK_LEVELS = 6;
const BACKGROUND = 210;
const entries = FACES.map((name) => {
  const { width, height, rows } = decode(readFileSync(join(source, "docs/img/faces", `${name}.png`)));
  if (width !== 20 || height !== 26) throw new Error(`${name}: expected 20×26, got ${width}×${height}`);
  const v = rows.map((row) => row.map(([r]) => r));
  // Background: the flat gray connected to the image edge.
  const bg = v.map((row) => row.map(() => false));
  const stack = [];
  for (let x = 0; x < width; x++) stack.push([x, 0], [x, height - 1]);
  for (let y = 0; y < height; y++) stack.push([0, y], [width - 1, y]);
  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= width || y >= height || bg[y][x] || v[y][x] !== BACKGROUND) continue;
    bg[y][x] = true;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  const touchesBg = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => bg[y + dy]?.[x + dx]);
  // Ink opacity per pixel, quantized to INK_LEVELS steps.
  const level = v.map((row, y) =>
    row.map((value, x) => {
      if (bg[y][x]) return 0;
      const paper = touchesBg(x, y) ? BACKGROUND : 255;
      return Math.round((Math.max(0, paper - value) / paper) * INK_LEVELS);
    }),
  );
  const fill = path(rows.map((row, y) => row.map((_, x) => !bg[y][x] && !touchesBg(x, y))), Boolean);
  const ink = [];
  for (let l = 1; l <= INK_LEVELS; l++) ink.push(path(level.map((row) => row.map((n) => n === l)), Boolean));
  return `  ${name}: { ink: ${JSON.stringify(ink)}, fill: ${JSON.stringify(fill)} },`;
});

const text = `// GENERATED by scripts/comic-faces.mjs from Microsoft Comic Chat's emotion-wheel faces
// (github.com/microsoft/comic-chat, docs/img/faces). Do not edit.
//
// Microsoft Comic Chat: MIT License, Copyright (c) Microsoft Corporation. The Comic Chat
// characters were illustrated by Jim Woodring. See THIRD_PARTY_NOTICES.md.

/** The seven faces of Comic Chat's emotion wheel. */
export type ComicFaceName = ${FACES.map((f) => JSON.stringify(f)).join(" | ")};

/** SVG path data on a 20×26 grid, one unit per original pixel. */
export const COMIC_FACE_SIZE = { width: 20, height: 26 } as const;

/** Ink paths from faintest to solid: path i is drawn at opacity (i + 1) / COMIC_FACE_INK_LEVELS. */
export const COMIC_FACE_INK_LEVELS = ${INK_LEVELS};

export const COMIC_FACES: Readonly<Record<ComicFaceName, { readonly ink: readonly string[]; readonly fill: string }>> = {
${entries.join("\n")}
};
`;
if (process.argv.includes("--check")) {
  if (readFileSync(OUT, "utf8") !== text) {
    console.error("src/comicFaces.ts is stale. Run: node packages/ui/scripts/comic-faces.mjs <comic-chat clone>");
    process.exit(1);
  }
  console.log("comic faces up to date");
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT} (${FACES.length} faces)`);
}
