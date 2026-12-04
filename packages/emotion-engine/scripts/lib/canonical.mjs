/**
 * Canonical bytes for Typelex results (directive §4 "Canonical identity", R2).
 *
 * Pure ECMAScript with no Node or DOM APIs, so the same file runs in Node and inside browser
 * pages for the parity check.
 *
 * - Object keys are sorted by UTF-16 code unit. Arrays keep their order.
 * - Strings use JSON escaping. Numbers use ECMAScript's shortest round-trip form.
 * - Non-finite numbers, `undefined` array elements, and non-plain objects THROW. A canonical
 *   result must never contain them. (`JSON.stringify` would silently write `null`.)
 * - A key whose value is `undefined` is omitted, matching `JSON.stringify` for objects.
 */
export function canonicalStringify(value) {
  return write(value, "$");
}

function write(value, path) {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`non-finite number at ${path}`);
      return Object.is(value, -0) ? "0" : String(value);
    case "string":
      return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value)) {
        return `[${value
          .map((item, i) => {
            if (item === undefined) throw new TypeError(`undefined array element at ${path}[${i}]`);
            return write(item, `${path}[${i}]`);
          })
          .join(",")}]`;
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) throw new TypeError(`non-plain object at ${path}`);
      const keys = Object.keys(value).sort(compareCodeUnits);
      const parts = [];
      for (const key of keys) {
        const item = value[key];
        if (item === undefined) continue;
        parts.push(`${JSON.stringify(key)}:${write(item, `${path}.${key}`)}`);
      }
      return `{${parts.join(",")}}`;
    }
    default:
      throw new TypeError(`unsupported ${typeof value} at ${path}`);
  }
}

function compareCodeUnits(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The 0.1.0 foundation emits NaN and undefined on some inputs (e.g. "constructor", §2). To
 * freeze those defects as data instead of letting canonicalization reject or hide them, the
 * baseline replaces them with explicit tags. Candidate engines are canonicalized strictly
 * with no tagging, so a NaN in a candidate is an error, not a recorded value.
 */
export function tagFoundationDefects(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : { __nonfinite__: String(value) };
  if (value === undefined) return { __undefined__: true };
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(tagFoundationDefects);
  const out = {};
  for (const key of Object.keys(value)) out[key] = tagFoundationDefects(value[key]);
  return out;
}

/**
 * Runs one engine over fixture items and returns per-item records ready for canonicalization.
 * Results are copied into plain objects first (`toPlain`), so prototype chains and getters
 * can't affect the bytes.
 */
export function buildOutputs(analyze, items, { tagDefects }) {
  return items.map((item) => {
    const raw = toPlain(analyze(item.text));
    return { id: item.id, result: tagDefects ? tagFoundationDefects(raw) : raw };
  });
}

function toPlain(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(toPlain);
  const out = {};
  for (const key of Object.keys(value)) out[key] = toPlain(value[key]);
  return out;
}
