import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { findProtectedSpans, scanTokens } from "./scan";

const values = (s: string) => scanTokens(s).map((t) => [t.kind, t.value]);

describe("scanTokens: emoji sequences are one opaque token (UTS #51 shapes)", () => {
  const cases: Array<[string, string]> = [
    ["ZWJ family", "👩‍👩‍👧"],
    ["skin-tone modifier", "👍🏽"],
    ["ZWJ + modifier", "🧑🏽‍💻"],
    ["regional-indicator flag", "🇯🇵"],
    ["keycap with VS16", "1️⃣"],
    ["keycap without VS16", "#⃣"],
    ["VS16 presentation", "❤️"],
    ["VS15 text presentation", "❤︎"],
    ["tag sequence flag", "🏴󠁧󠁢󠁳󠁣󠁴󠁿"],
    ["ZWJ with VS16 inside", "🏳️‍🌈"],
  ];
  for (const [label, emoji] of cases) {
    it(label, () => {
      const tokens = scanTokens(`${emoji} love`);
      expect(tokens.map((t) => [t.kind, t.value, t.start, t.end])).toEqual([
        ["emoji", emoji, 0, emoji.length],
        ["word", "love", emoji.length + 1, emoji.length + 5],
      ]);
    });
  }

  it("a skin-tone variant is one token whose value keeps the modifier (it can't select a different rule)", () => {
    expect(values("👍 👍🏻 👍🏿")).toEqual([
      ["emoji", "👍"],
      ["emoji", "👍🏻"],
      ["emoji", "👍🏿"],
    ]);
  });
});

describe("scanTokens: words", () => {
  it("keeps internal apostrophes (ASCII, U+2019, U+02BC), underscores, and hyphens", () => {
    expect(values("I'm wasn’t Iʼd snake_case well-known")).toEqual([
      ["word", "I'm"],
      ["word", "wasn’t"],
      ["word", "Iʼd"],
      ["word", "snake_case"],
      ["word", "well-known"],
    ]);
  });

  it("treats U+02BC as a letter on both paths (regression: the fast path once split “aʼ”)", () => {
    expect(values("aʼ ʼa Iʼm")).toEqual([
      ["word", "aʼ"],
      ["word", "ʼa"],
      ["word", "Iʼm"],
    ]);
  });

  it("does not absorb a trailing apostrophe or closing quote (0.1.0 did: “furious’”)", () => {
    expect(values("‘I’m furious’ friends' -dash")).toEqual([
      ["word", "I’m"],
      ["word", "furious"],
      ["word", "friends"],
      ["word", "dash"],
    ]);
  });

  it("includes combining marks, and a leading combining mark does not start a word", () => {
    expect(values("cafe\u0301 \u0301happy")).toEqual([
      ["word", "cafe\u0301"],
      ["word", "happy"],
    ]);
  });

  it("handles RTL letters and mixed scripts", () => {
    expect(values("אני שמח happy")).toEqual([
      ["word", "אני"],
      ["word", "שמח"],
      ["word", "happy"],
    ]);
  });
});

describe("scanTokens: emoticons and punctuation", () => {
  it("recognizes curated emoticons only between boundaries", () => {
    expect(values(":) <3 ok :-D! ;)")).toEqual([
      ["emoticon", ":)"],
      ["emoticon", "<3"],
      ["word", "ok"],
      ["emoticon", ":-D"],
      ["punctuation", "!"],
      ["emoticon", ";)"],
    ]);
    // Not emoticons: inside a time, a URL-ish string, or glued to text.
    expect(values("01:30 a:)b x:Dy").filter(([k]) => k === "emoticon")).toEqual([]);
  });

  it("groups runs of ! and ?", () => {
    expect(values("what?!?! no!!")).toEqual([
      ["word", "what"],
      ["punctuation", "?!?!"],
      ["word", "no"],
      ["punctuation", "!!"],
    ]);
  });
});

describe("scanTokens: always advances on malformed input", () => {
  it("skips lone surrogates, stray ZWJ/VS16, and lone combining marks", () => {
    const s = "\ud83d sad \ude00 \u200d \ufe0f \u0301 ok";
    expect(values(s)).toEqual([
      ["word", "sad"],
      ["word", "ok"],
    ]);
  });

  it("terminates on long unstructured input", () => {
    const s = "\u200d".repeat(10_000) + "\ud83d".repeat(10_000);
    expect(scanTokens(s)).toEqual([]);
  });
});

// --- Differential: the ASCII fast path must equal a regex-only reference -----------------

const EMOJI_ELEMENT = String.raw`(?:\p{RI}\p{RI}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\p{EMod}|[\uFE0E\uFE0F]\u20E3?|[\u{E0020}-\u{E007E}]+\u{E007F})?)`;
const REFERENCE = new RegExp(
  // Written independently from scan.ts's pieces: one regex, no fast path. U+02BC is matched
  // by \p{L}, as Unicode classifies it.
  String.raw`(?<emoji>${EMOJI_ELEMENT}(?:\u200D${EMOJI_ELEMENT})*|\p{RI})|(?<word>[\p{L}\p{N}](?:[\p{L}\p{N}\p{M}]|['\u2019_-](?=[\p{L}\p{N}]))*)|(?<punctuation>[!?]+)`,
  "gu",
);
function reference(s: string) {
  return [...s.matchAll(REFERENCE)].map((m) => {
    const kind = m.groups?.emoji ? "emoji" : m.groups?.word ? "word" : "punctuation";
    return [kind, m[0], m.index ?? 0];
  });
}

// Pieces that stress fast-path/regex hand-off: ASCII, joiners, non-ASCII letters, combining
// marks, emoji parts, lone surrogates. No ':' ';' '<', so emoticons (which have boundary rules
// of their own) are excluded from this property.
const PIECES = [
  "a", "Z", "7", "0", "'", "\u2019", "\u02bc", "_", "-", " ", "!", "?", ".", "é", "ß", "ﬁ", "Ｈ",
  "\u0301", "\u05d0", "\u4e2d", "👩", "\u200d", "🏽", "\ufe0f", "\u20e3", "#", "*", "🇯", "🇵", "❤",
  "\ud83d", "\ude00", "\u{E0067}", "\u{E007F}", "🏴",
];
const text = fc.array(fc.constantFrom(...PIECES), { maxLength: 40 }).map((p) => p.join(""));

describe("scanTokens properties", () => {
  it("fast path ≡ regex-only reference on arbitrary strings", () => {
    fc.assert(
      fc.property(text, (s) => {
        expect(scanTokens(s).map((t) => [t.kind, t.value, t.start])).toEqual(reference(s));
      }),
      { numRuns: 3000 },
    );
  });

  it("tokens round-trip, are sorted, and never overlap", () => {
    fc.assert(
      fc.property(fc.oneof(text, fc.string({ maxLength: 80 }), fc.string({ maxLength: 40, unit: "grapheme" })), (s) => {
        let prevEnd = 0;
        for (const t of scanTokens(s, findProtectedSpans(s))) {
          expect(s.slice(t.start, t.end)).toBe(t.value);
          expect(t.start).toBeGreaterThanOrEqual(prevEnd);
          expect(t.end).toBeGreaterThan(t.start);
          prevEnd = t.end;
        }
      }),
      { numRuns: 2000 },
    );
  });
});

// --- Protected spans --------------------------------------------------------------------

const kinds = (s: string) => findProtectedSpans(s).map((p) => [p.kind, s.slice(p.start, p.end)]);

describe("findProtectedSpans", () => {
  it("protects URLs, emails, inline code, fences, mentions, channels, paths, and quoted-reply lines", () => {
    expect(kinds("see https://ex.com/happy?love=1 now")).toEqual([["url", "https://ex.com/happy?love=1"]]);
    expect(kinds("www.sad.example")).toEqual([["url", "www.sad.example"]]);
    expect(kinds("mail me@sad.example")).toEqual([["email", "me@sad.example"]]);
    expect(kinds("grep for `love` ok")).toEqual([["code", "`love`"]]);
    expect(kinds("```\nsad = true\n```\nhi")).toEqual([["code", "```\nsad = true\n```"]]);
    expect(kinds("ping @sad.bot and #happy")).toEqual([
      ["mention", "@sad.bot"],
      ["channel", "#happy"],
    ]);
    expect(kinds("open ./src/happy/sad.ts")).toEqual([["path", "./src/happy/sad.ts"]]);
    expect(kinds("edit love-notes.md")).toEqual([["path", "love-notes.md"]]);
    expect(kinds("> I'm furious\nI'm scared")).toEqual([["quoted_reply", "> I'm furious"]]);
  });

  it("protects unfinished constructs conservatively while typing", () => {
    expect(kinds("look at `happy")).toEqual([["code", "`happy"]]);
    expect(kinds("```\nsad")).toEqual([["code", "```\nsad"]]);
    expect(kinds("https://")).toEqual([["url", "https://"]]);
  });

  it("does not protect ordinary prose that only resembles these forms", () => {
    for (const s of ["I’m happy", "C# is fine", "rock & roll", "AT&T", "file: report", "irc: down", "ready.go"]) {
      expect({ s, spans: kinds(s) }).toEqual({ s, spans: [] });
    }
  });

  it("protects “#1” as a channel: a valid IRC name and never an affect cue (documented over-protection)", () => {
    expect(kinds("I'm #1")).toEqual([["channel", "#1"]]);
  });

  it("returns sorted, non-overlapping spans", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom("`", "``", "```", "\n", ">", " ", "@x", "#y", "a.ts", "https://", "me@x.io", "love", "/a/b"), { maxLength: 25 }), (parts) => {
        const spans = findProtectedSpans(parts.join(""));
        for (let i = 1; i < spans.length; i++) expect(spans[i]!.start).toBeGreaterThanOrEqual(spans[i - 1]!.end);
      }),
    );
  });
});
