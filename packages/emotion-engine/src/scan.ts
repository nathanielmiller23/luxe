/**
 * Single-pass scanner over the ORIGINAL string (directive §5.1).
 *
 * It returns tokens with half-open UTF-16 ranges `[start, end)` into the exact input, and
 * protected ranges (URLs, code, mentions, …) whose contents must never act as affect evidence.
 *
 * Token classes:
 *   word      [\p{L}\p{N}] followed by letters, numbers, combining marks, or an internal
 *             joiner (' ’ _ -) that is itself followed by a letter or number. A joiner at the
 *             end of a word is not part of it. U+02BC (ʼ) is a Unicode letter (Lm), so it
 *             always belongs to the word.
 *   emoji     one complete UTS #51 emoji sequence (ZWJ chains, modifiers, variation
 *             selectors, keycaps, flag pairs, tag sequences), as ONE opaque token.
 *   emoticon  a short curated ASCII list, recognized only between boundaries.
 *   punctuation  runs of ! and ?
 *
 * Everything else is skipped one UTF-16 unit at a time, including a lone surrogate or a
 * stray ZWJ or variation selector, so the scanner always advances.
 *
 * Speed: ASCII letters and digits use a hand-written fast path. Anything non-ASCII falls back
 * to sticky Unicode regexes. `scan.test.ts` checks the fast path against a pure-regex reference
 * over arbitrary strings, so both paths give identical tokens.
 *
 * Unicode dependency: `\p{…}` classes and NFKC come from the runtime. The parity harness
 * compares canonical bytes across Node and the browser engines. An emoji newer than a runtime's
 * Unicode tables could tokenize differently there, so parity fixtures stick to long-assigned
 * emoji, and the scanner never builds a decision on unassigned code points.
 */
import { normalizeToken } from "./normalize";
import type { ProtectedKind, ProtectedSpan, Token } from "./types";

// --- emoji (UTS #51 sequence shapes) --------------------------------------------------------
const EMOJI_ELEMENT = String.raw`(?:\p{RI}\p{RI}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\p{EMod}|[\uFE0E\uFE0F]\u20E3?|[\u{E0020}-\u{E007E}]+\u{E007F})?)`;
const EMOJI_AT = new RegExp(String.raw`${EMOJI_ELEMENT}(?:\u200D${EMOJI_ELEMENT})*|\p{RI}`, "uy");

// --- words -------------------------------------------------------------------------------
const WORD_START_AT = /[\p{L}\p{N}]/uy;
const WORD_CONTINUE_AT = /(?:[\p{L}\p{N}\p{M}]|['\u2019_-](?=[\p{L}\p{N}]))*/uy;

// --- emoticons ---------------------------------------------------------------------------
// Longest first, so ":-)" wins over ":-". Matched only after start/whitespace and before
// end/whitespace/terminal punctuation.
const EMOTICONS = [":'(", ":-)", ":-(", ":-D", ";-)", ":-/", ":)", ":(", ":D", ";)", ":P", ":p", ":/", "<3"] as const;

function isAsciiAlnum(c: number): boolean {
  return (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
}
/**
 * Joiners that the fast path handles itself. U+02BC MODIFIER LETTER APOSTROPHE is *not* here:
 * Unicode classifies it as a letter (Lm), so it's part of a word wherever it appears, and the
 * Unicode path handles it. Treating it as a joiner here once split "aʼ" differently on the two
 * paths. The differential property test caught that.
 */
function isJoiner(c: number): boolean {
  return c === 0x27 || c === 0x5f || c === 0x2d || c === 0x2019;
}
function isSpace(c: number): boolean {
  return c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c === 0x0c || c === 0x0b || c === 0xa0;
}

function matchAt(re: RegExp, input: string, at: number): number {
  re.lastIndex = at;
  return re.exec(input) ? re.lastIndex : at;
}

/** End of the word starting at `start` (which is known to be a word-start character). */
function wordEnd(input: string, start: number): number {
  let i = start;
  const n = input.length;
  // ASCII fast path. When a non-ASCII unit shows up, hand over to the Unicode regex, which
  // continues with exactly the same grammar from that position.
  for (;;) {
    if (i >= n) return i;
    const c = input.charCodeAt(i);
    if (c >= 0x80 && c !== 0x2019) break;
    if (i === start) {
      if (isAsciiAlnum(c)) {
        i++;
        continue;
      }
      break; // non-ASCII start: regex path
    }
    if (isAsciiAlnum(c)) {
      i++;
      continue;
    }
    if (isJoiner(c)) {
      const next = i + 1 < n ? input.charCodeAt(i + 1) : -1;
      if (next >= 0 && isAsciiAlnum(next)) {
        i += 2;
        continue;
      }
      if (next >= 0x80) break; // joiner before non-ASCII: let the regex decide
      return i;
    }
    return i;
  }
  if (i === start) {
    const afterStart = matchAt(WORD_START_AT, input, i);
    if (afterStart === i) return i;
    i = afterStart;
  }
  return matchAt(WORD_CONTINUE_AT, input, i);
}

function emoticonAt(input: string, i: number): number {
  const prev = i > 0 ? input.charCodeAt(i - 1) : -1;
  if (prev !== -1 && !isSpace(prev)) return i;
  for (const e of EMOTICONS) {
    if (!input.startsWith(e, i)) continue;
    const after = i + e.length;
    const next = after < input.length ? input.charCodeAt(after) : -1;
    if (next === -1 || isSpace(next) || next === 0x21 || next === 0x3f || next === 0x2e || next === 0x2c) return after;
  }
  return i;
}

function makeToken(input: string, index: number, start: number, end: number, kind: Token["kind"], spans: readonly ProtectedSpan[]): Token {
  const value = input.slice(start, end);
  const protectedBy = protectionAt(spans, start, end);
  return {
    index,
    value,
    normalized: kind === "word" ? normalizeToken(value) : value,
    kind,
    start,
    end,
    ...(protectedBy ? { protected: protectedBy } : {}),
  };
}

function protectionAt(spans: readonly ProtectedSpan[], start: number, end: number): ProtectedKind | undefined {
  for (const s of spans) {
    if (s.start >= end) return undefined; // spans are sorted
    if (s.end > start) return s.kind;
  }
  return undefined;
}

export function scanTokens(input: string, spans: readonly ProtectedSpan[] = []): Token[] {
  const tokens: Token[] = [];
  const n = input.length;
  let i = 0;
  while (i < n) {
    const c = input.charCodeAt(i);

    if (c < 0x80) {
      // Keycap: "1️⃣" must be one emoji, not the word "1".
      if ((isAsciiAlnum(c) || c === 0x23 || c === 0x2a) && i + 1 < n) {
        const next = input.charCodeAt(i + 1);
        if (next === 0xfe0f || next === 0x20e3) {
          const end = matchAt(EMOJI_AT, input, i);
          if (end > i) {
            tokens.push(makeToken(input, tokens.length, i, end, "emoji", spans));
            i = end;
            continue;
          }
        }
      }
      if (isAsciiAlnum(c)) {
        const end = wordEnd(input, i);
        tokens.push(makeToken(input, tokens.length, i, end, "word", spans));
        i = end;
        continue;
      }
      if (c === 0x21 || c === 0x3f) {
        let end = i + 1;
        while (end < n && (input.charCodeAt(end) === 0x21 || input.charCodeAt(end) === 0x3f)) end++;
        tokens.push(makeToken(input, tokens.length, i, end, "punctuation", spans));
        i = end;
        continue;
      }
      if (c === 0x3a || c === 0x3b || c === 0x3c) {
        const end = emoticonAt(input, i);
        if (end > i) {
          tokens.push(makeToken(input, tokens.length, i, end, "emoticon", spans));
          i = end;
          continue;
        }
      }
      i++;
      continue;
    }

    const emojiEnd = matchAt(EMOJI_AT, input, i);
    if (emojiEnd > i) {
      tokens.push(makeToken(input, tokens.length, i, emojiEnd, "emoji", spans));
      i = emojiEnd;
      continue;
    }
    const end = wordEnd(input, i);
    if (end > i) {
      tokens.push(makeToken(input, tokens.length, i, end, "word", spans));
      i = end;
      continue;
    }
    i++; // anything else, including a lone surrogate or a stray joiner: always advance
  }
  return tokens;
}

// --- protected spans (§5.1.3) ------------------------------------------------------------

interface SpanRule {
  readonly kind: ProtectedKind;
  readonly pattern: RegExp;
}

/**
 * Higher-priority rules claim ranges first. A later rule's match that overlaps an already
 * claimed range is dropped, so the result is sorted and never overlaps. Unfinished constructs
 * (an unclosed fence or backtick, a scheme with nothing after it yet) are protected to the end of
 * the fence or line. That's the conservative choice while someone is mid-typing.
 */
const SPAN_RULES: readonly SpanRule[] = [
  { kind: "code", pattern: /```[\s\S]*?(?:```|$)/g },
  { kind: "code", pattern: /`[^`\n]*(?:`|$)/gm },
  { kind: "quoted_reply", pattern: /^[ \t]*>[^\n]*/gm },
  // Requires "://" (or "mailto:"), so prose like "file: report" or "irc: down" isn't protected.
  // A scheme with nothing after it yet ("https://") is protected while it's being typed.
  { kind: "url", pattern: /\b(?:(?:https?|ftp|ircs?|wss?|file):\/\/|mailto:)[^\s<>"'`]*/gi },
  { kind: "url", pattern: /\bwww\.[^\s<>"'`]+/gi },
  { kind: "email", pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g },
  { kind: "path", pattern: /(?<![\w/])(?:~|\.{1,2})?\/(?:[\w.-]+\/)+[\w.-]*/g },
  // Filename-looking tokens. Extensions that are also common English words or single letters
  // ("go", "c", "h") are left out, so "ready.go" or "plan b.c" aren't mistaken for files.
  { kind: "path", pattern: /\b[\w-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|txt|log|py|rb|rs|java|kt|cpp|yaml|yml|toml|ini|sh|css|scss|html|svg|png|jpe?g|gif|webp|pdf|zip|tar|gz|csv|lock)\b/gi },
  { kind: "mention", pattern: /(?<![\w@])@[A-Za-z0-9_[\]\\^{}|`-]+(?:\.[A-Za-z0-9_-]+)*/g },
  { kind: "channel", pattern: /(?<![\w&#])[#&][^\s,:#&!?.]+/g },
];

export function findProtectedSpans(input: string): ProtectedSpan[] {
  const claimed: ProtectedSpan[] = [];
  for (const rule of SPAN_RULES) {
    rule.pattern.lastIndex = 0;
    for (const m of input.matchAll(rule.pattern)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (end <= start) continue;
      if (claimed.some((s) => start < s.end && end > s.start)) continue;
      claimed.push({ start, end, kind: rule.kind });
    }
  }
  return claimed.sort((a, b) => a.start - b.start);
}
