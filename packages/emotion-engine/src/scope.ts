/**
 * Clause structure, attribution, and modifier scope (directive §5.3). Each rule is bounded
 * and tested on its own. There's no parser, named-entity dictionary, or user profile.
 *
 * Order of decisions for each lexicon anchor:
 *   phrase/mask matching (longest first) → protected text → quotation → irony marker →
 *   hypothetical clause → experiencer (who feels it) → negation scope → tense →
 *   degree modifier → exclamation accent and emphasis.
 * The first rule that excludes an anchor wins, and the exclusion is recorded with its reason
 * and the source range that caused it.
 */
import { lookupElongated, type AnchorRule, type ModifierRule, type PackLookups } from "./lookup";
import { DEGREE_WINDOW, IRONIC_SIGNALS, NEGATION_WINDOW, SCAN_TOKEN_CAP } from "./policy";
import type { Attribution, ExclusionReason, ProtectedSpan, RelatedSpan, Span, Token } from "./types";

// --- Quotations ------------------------------------------------------------------------------

export interface Quote extends Span {
  /** False when the closing mark hasn't been typed yet. It's quoted to the end of the line. */
  readonly closed: boolean;
}

const WORD_CHAR = /[\p{L}\p{N}]/u;
const isWordChar = (ch: string | undefined) => ch !== undefined && WORD_CHAR.test(ch);

function lineEnd(input: string, from: number): number {
  const nl = input.indexOf("\n", from);
  return nl === -1 ? input.length : nl;
}

/**
 * Finds quoted ranges, marks included. Pairs: “…”, «…», "…", ‘…’, and ASCII '…'.
 *
 * - U+2019 (’) closes a ‘ only when no letter or digit follows it, so the apostrophe in
 *   “I’m” never closes, and a lone ’ never opens anything.
 * - An ASCII ' opens only at a word start, and only when a matching closer exists on the same
 *   line. Otherwise it's an apostrophe ("friends' party", "'tis").
 * - An unambiguous opener (“ « ‘ ") without a closer quotes to the end of its line. That's the
 *   conservative reading of an unfinished quote while someone is typing (§5.1.3).
 * - Quotes don't nest, and protected spans (code, URLs, …) are skipped.
 */
export function findQuotes(input: string, protectedSpans: readonly ProtectedSpan[]): Quote[] {
  const quotes: Quote[] = [];
  let p = 0;
  let i = 0;
  const n = input.length;
  while (i < n) {
    while (p < protectedSpans.length && protectedSpans[p]!.end <= i) p++;
    const prot = protectedSpans[p];
    if (prot && prot.start <= i) {
      i = prot.end;
      continue;
    }
    const ch = input[i]!;
    const eol = lineEnd(input, i);
    let quote: Quote | null = null;

    const pair = (close: string) => {
      const j = input.indexOf(close, i + 1);
      return j !== -1 && j < eol ? { start: i, end: j + 1, closed: true } : { start: i, end: eol, closed: false };
    };

    if (ch === "“") quote = pair("”");
    else if (ch === "«") quote = pair("»");
    else if (ch === '"') quote = pair('"');
    else if (ch === "‘") {
      let j = i + 1;
      for (; j < eol; j++) if (input[j] === "’" && !isWordChar(input[j + 1])) break;
      quote = j < eol ? { start: i, end: j + 1, closed: true } : { start: i, end: eol, closed: false };
    } else if (ch === "'" && (i === 0 || /[\s([{]/.test(input[i - 1]!)) && isWordChar(input[i + 1])) {
      for (let j = i + 2; j < eol; j++) {
        if (input[j] === "'" && !/\s/.test(input[j - 1]!) && !isWordChar(input[j + 1])) {
          quote = { start: i, end: j + 1, closed: true };
          break;
        }
      }
    }

    if (quote) {
      quotes.push(quote);
      i = Math.max(quote.end, i + 1);
    } else i++;
  }
  return quotes;
}

// --- Clauses ---------------------------------------------------------------------------------

export interface Clause {
  readonly index: number;
  readonly firstToken: number;
  /** Set when the clause starts with a contrast marker ("but", "though", …). */
  readonly contrastToken?: number;
  /** True if the clause starts at a sentence-level boundary (. ; : newline, ! ?, quote edge). */
  readonly hardStart: boolean;
}

export interface Structure {
  readonly clauses: readonly Clause[];
  /** Clause index per token. */
  readonly clauseOf: readonly number[];
  /** Quote index per token, or -1. */
  readonly quoteOf: readonly number[];
  readonly quotes: readonly Quote[];
  /** True when any boundary (soft or hard) lies between token k-1 and token k. */
  readonly boundaryBefore: readonly boolean[];
}

const HARD_GAP = /[.;:\n…]/;
const SOFT_GAP = /[,—–]|\s-\s/;


export function segment(input: string, tokens: readonly Token[], quotes: readonly Quote[], pack: PackLookups): Structure {
  const clauses: Clause[] = [];
  const clauseOf: number[] = [];
  const quoteOf: number[] = [];
  const boundaryBefore: boolean[] = [];
  let prevEnd = 0;
  let prevQuote = -1;
  let qp = 0; // quotes are sorted and disjoint, and tokens are sorted: one moving pointer is O(n)

  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    while (qp < quotes.length && quotes[qp]!.end <= t.start) qp++;
    const cand = quotes[qp];
    const q = cand && t.start >= cand.start && t.end <= cand.end ? qp : -1;
    let hard = k === 0;
    let soft = false;
    if (k > 0) {
      const gap = input.slice(prevEnd, t.start);
      if (HARD_GAP.test(gap) || q !== prevQuote || tokens[k - 1]!.kind === "punctuation") hard = true;
      else if (SOFT_GAP.test(gap)) soft = true;
    }
    const isContrast = t.kind === "word" && t.protected === undefined && pack.classes.contrast.has(t.normalized);
    if (hard || isContrast) {
      clauses.push({ index: clauses.length, firstToken: k, hardStart: hard, ...(isContrast ? { contrastToken: k } : {}) });
    }
    clauseOf.push(clauses.length - 1);
    quoteOf.push(q);
    boundaryBefore.push(k > 0 && (hard || soft || isContrast));
    prevEnd = t.end;
    prevQuote = q;
  }
  return { clauses, clauseOf, quoteOf, quotes, boundaryBefore };
}

// --- Ablation switches (evaluation only; directive §8 "External comparisons and ablations") ---

/** Mechanisms an experiment can switch off. The shipped engine always passes `NO_ABLATION`. */
export interface Ablation {
  /** Multi-token phrases and masks. Single-token anchors still match. */
  readonly phrases: boolean;
  /** Quotation, reported speech, experiencer, hypothetical, description, and irony exclusions. */
  readonly attribution: boolean;
  /** Negation scope. */
  readonly scope: boolean;
  /** Degree modifiers, "!" accent, emphasis (caps and elongation), and elongation recovery. */
  readonly styling: boolean;
}
export const NO_ABLATION: Ablation = { phrases: true, attribution: true, scope: true, styling: true };

// --- Matching (§5.2: longest eligible phrase, then specificity, then rule ID) -----------------

export interface AnchorMatch {
  readonly kind: "anchor";
  readonly start: number;
  /** Exclusive token index. */
  readonly end: number;
  readonly rule: AnchorRule;
  readonly elongated: boolean;
}
export interface MaskMatch {
  readonly kind: "mask";
  readonly start: number;
  readonly end: number;
  readonly ruleId: string;
}
export type Match = AnchorMatch | MaskMatch;

const matchable = (t: Token) => (t.kind === "word" || t.kind === "emoji" || t.kind === "emoticon") && t.protected === undefined;

/**
 * One left-to-right pass. At each unconsumed token, the longest phrase or mask that matches
 * consecutive eligible tokens wins. A phrase may not cross a clause boundary or a quotation
 * edge. Otherwise a single-token anchor (with elongation recovery). A winning match consumes
 * its tokens, so they are never re-read as anchors, negators, modifiers, or subjects.
 */
export function findMatches(tokens: readonly Token[], structure: Structure, pack: PackLookups, ablation: Ablation): { matches: Match[]; consumedBy: Int32Array; protectedAnchors: Array<{ index: number; rule: AnchorRule }> } {
  const consumedBy = new Int32Array(tokens.length).fill(-1);
  const matches: Match[] = [];
  const protectedAnchors: Array<{ index: number; rule: AnchorRule }> = [];
  const { clauseOf, quoteOf, boundaryBefore } = structure;

  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.kind !== "word" && t.kind !== "emoji" && t.kind !== "emoticon") continue;
    if (t.protected !== undefined) {
      const rule = pack.anchors.get(t.normalized);
      if (rule) protectedAnchors.push({ index: k, rule });
      continue;
    }

    let match: Match | undefined;
    if (ablation.phrases) {
      for (const cand of pack.phrases.get(t.normalized) ?? []) {
        const end = k + cand.tokens.length;
        if (end > tokens.length) continue;
        let ok = true;
        for (let i = 1; i < cand.tokens.length && ok; i++) {
          const ti = tokens[k + i]!;
          ok = matchable(ti) && ti.normalized === cand.tokens[i] && clauseOf[k + i] === clauseOf[k] && quoteOf[k + i] === quoteOf[k] && (!boundaryBefore[k + i] || cand.acrossComma === true);
        }
        if (!ok) continue;
        match = cand.kind === "anchor" ? { kind: "anchor", start: k, end, rule: cand.rule!, elongated: false } : { kind: "mask", start: k, end, ruleId: cand.ruleId };
        break;
      }
    }
    if (!match) {
      const hit = ablation.styling ? lookupElongated(pack.anchors, t.normalized) : pack.anchors.has(t.normalized) ? { value: pack.anchors.get(t.normalized)!, elongated: false } : undefined;
      if (hit) match = { kind: "anchor", start: k, end: k + 1, rule: hit.value, elongated: hit.elongated };
    }
    if (!match) continue;
    matches.push(match);
    for (let i = match.start; i < match.end; i++) consumedBy[i] = matches.length - 1;
    k = match.end - 1;
  }
  return { matches, consumedBy, protectedAnchors };
}

// --- Per-anchor scope ------------------------------------------------------------------------

interface Base {
  /** First token of the anchor (a phrase spans `tokenIndex` .. `endToken` - 1). */
  readonly tokenIndex: number;
  readonly endToken: number;
  readonly rule: AnchorRule;
  readonly clause: number;
}

export type AnchorScope =
  | (Base & { readonly status: "excluded"; readonly reason: ExclusionReason; readonly related: readonly RelatedSpan[] })
  | (Base & { readonly status: "negated"; readonly attribution: Attribution; readonly negator: number })
  | (Base & {
      readonly status: "eligible";
      readonly attribution: Attribution;
      readonly past?: { readonly tokenIndex: number };
      readonly degree?: { readonly tokenIndex: number; readonly rule: ModifierRule };
      readonly accent?: { readonly tokenIndex: number; readonly count: number };
      /** Caps or elongation on the anchor or its degree modifier: intensity only. */
      readonly emphasis?: { readonly tokenIndex: number; readonly kind: "caps" | "elongation" };
    });

const span = (t: Token, role: RelatedSpan["role"]): RelatedSpan => ({ start: t.start, end: t.end, role });
const rangeSpan = (tokens: readonly Token[], a: number, b: number, role: RelatedSpan["role"]): RelatedSpan => ({ start: tokens[a]!.start, end: tokens[b - 1]!.end, role });

type DeterminerKind = "self" | "addressee" | "other" | "reported" | "deictic";

/**
 * One forward pass that records, for every token position k, what a backward scan over its
 * clause would find: the nearest experiencer-determining word, the first word that rules out a
 * subject-less interjection, the first conditional marker, and the latest past-tense marker.
 * This keeps attribution O(n). Tokens consumed by a phrase or mask are neither subjects nor
 * blockers ("miss you" doesn't make the next cue the addressee's).
 */
interface ClauseState {
  readonly determiner: Int32Array;
  readonly kindAt: readonly (DeterminerKind | undefined)[];
  readonly blocker: Int32Array;
  readonly condition: Int32Array;
  /** The first reporting word ("said", "told") earlier in the clause, or -1. */
  readonly reporting: Int32Array;
  readonly past: Int32Array;
  readonly clauseEndDeterminer: Int32Array;
}

function determinerKindOf(w: string, pack: PackLookups): DeterminerKind | undefined {
  const c = pack.classes;
  if (pack.negators.has(w)) return undefined;
  if (c.firstPerson.has(w) || c.possessive.has(w)) return "self";
  if (c.secondPerson.has(w)) return "addressee";
  if (c.thirdPerson.has(w)) return "other";
  if (c.reporting.has(w)) return "reported";
  if (c.deictic.has(w)) return "deictic";
  return undefined;
}

function allowedBeforeInterjection(word: string, pack: PackLookups): boolean {
  const c = pack.classes;
  const ok = (w: string) =>
    c.prefix.has(w) || c.coordinator.has(w) || c.contrast.has(w) || c.negationBlocker.has(w) || c.past.has(w) ||
    pack.modifiers.has(w) || pack.negators.has(w) || pack.anchors.has(w);
  if (ok(word)) return true;
  // Elongated forms of allowed words ("sooo", "ohhh") are allowed too.
  if (!/(\p{L})\1\1/u.test(word)) return false;
  return ok(word.replace(/(\p{L})\1{2,}/gu, "$1")) || ok(word.replace(/(\p{L})\1{2,}/gu, "$1$1"));
}

function clauseState(tokens: readonly Token[], clauseOf: readonly number[], clauseCount: number, consumedBy: Int32Array, pack: PackLookups): ClauseState {
  const n = tokens.length;
  const determiner = new Int32Array(n).fill(-1);
  const blocker = new Int32Array(n).fill(-1);
  const condition = new Int32Array(n).fill(-1);
  const reporting = new Int32Array(n).fill(-1);
  const past = new Int32Array(n).fill(-1);
  const kindAt: (DeterminerKind | undefined)[] = new Array(n).fill(undefined);
  const clauseEndDeterminer = new Int32Array(clauseCount).fill(-1);
  let d = -1;
  let b = -1;
  let cnd = -1;
  let rep = -1;
  let pst = -1;
  let clause = -1;
  for (let k = 0; k < n; k++) {
    if (clauseOf[k] !== clause) {
      clause = clauseOf[k]!;
      d = b = cnd = rep = pst = -1;
    }
    determiner[k] = d;
    blocker[k] = b;
    condition[k] = cnd;
    reporting[k] = rep;
    past[k] = pst;
    const t = tokens[k]!;
    if (t.kind !== "word" || t.protected !== undefined || consumedBy[k] !== -1) continue;
    const w = t.normalized;
    const kind = determinerKindOf(w, pack);
    if (kind) {
      kindAt[k] = kind;
      d = k;
      clauseEndDeterminer[clause] = k;
    }
    if (b === -1 && !allowedBeforeInterjection(w, pack)) b = k;
    if (cnd === -1 && pack.classes.conditional.has(w)) cnd = k;
    if (rep === -1 && pack.classes.reporting.has(w)) rep = k;
    if (pack.classes.past.has(w)) pst = k;
  }
  return { determiner, kindAt, blocker, condition, reporting, past, clauseEndDeterminer };
}

/**
 * Per clause, the "?" that closes it when the clause is a yes/no question: its first word (after
 * any contrast or coordinator) opens a question ("is it scary?", "did you have fun?"). Returns -1
 * otherwise. Negative openers ("isn't that sad?") aren't in the class: they're usually rhetorical.
 * A wh- question ("why is this so funny?") is often an exclamation, so it isn't one (0.4.0-dev.4).
 */
function polarQuestions(tokens: readonly Token[], clauses: readonly Clause[], consumedBy: Int32Array, pack: PackLookups): Int32Array {
  const out = new Int32Array(clauses.length).fill(-1);
  const c = pack.classes;
  for (let i = 0; i < clauses.length; i++) {
    const first = clauses[i]!.firstToken;
    const last = (i + 1 < clauses.length ? clauses[i + 1]!.firstToken : tokens.length) - 1;
    const end = tokens[last]!;
    if (end.kind !== "punctuation" || end.protected !== undefined || !end.value.includes("?")) continue;
    for (let k = first; k < last; k++) {
      const t = tokens[k]!;
      if (t.kind !== "word" || t.protected !== undefined) continue;
      if (consumedBy[k] === -1 && (c.contrast.has(t.normalized) || c.coordinator.has(t.normalized))) continue;
      if (consumedBy[k] === -1 && c.questionOpener.has(t.normalized)) out[i] = last;
      break;
    }
  }
  return out;
}

type Determination = { kind: "eligible"; attribution: Attribution } | { kind: "excluded"; reason: ExclusionReason } | { kind: "none" };

function resolveDeterminer(kind: DeterminerKind | undefined, rule: AnchorRule): Determination {
  switch (kind) {
    case undefined:
      return { kind: "none" };
    case "self":
      return { kind: "eligible", attribution: "self" };
    case "addressee":
      return { kind: "excluded", reason: "addressee" };
    case "other":
      return { kind: "excluded", reason: "other_experiencer" };
    case "reported":
      return { kind: "excluded", reason: "reported" };
    case "deictic":
      return rule.evaluative ? { kind: "eligible", attribution: "deictic" } : { kind: "excluded", reason: "not_self_attributed" };
  }
}

/** Explicit irony markers outside protected text and quotations: "/s" as a standalone token. */
export function findIronyMarkers(input: string, protectedSpans: readonly ProtectedSpan[], structure: Structure): Span[] {
  const out: Span[] = [];
  for (const m of input.matchAll(/(?<!\S)\/s(?!\S)/g)) {
    const start = m.index ?? 0;
    const end = start + 2;
    if (protectedSpans.some((p) => start < p.end && end > p.start)) continue;
    if (structure.quotes.some((q) => start >= q.start && end <= q.end)) continue;
    out.push({ start, end });
  }
  return out;
}

function isCaps(value: string): boolean {
  const letters = value.replace(/[^\p{L}]/gu, "");
  return letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/** Decides each anchor's eligibility and its modifiers. */
export function scopeAnchors(
  input: string,
  tokens: readonly Token[],
  structure: Structure,
  pack: PackLookups,
  protectedSpans: readonly ProtectedSpan[],
  ablation: Ablation = NO_ABLATION,
): { scoped: AnchorScope[]; masks: MaskMatch[] } {
  const { clauses, clauseOf, quoteOf, quotes, boundaryBefore } = structure;
  const c = pack.classes;
  const { matches, consumedBy, protectedAnchors } = findMatches(tokens, structure, pack, ablation);
  const anchorAt = new Map<number, AnchorMatch>();
  for (const m of matches) if (m.kind === "anchor") anchorAt.set(m.start, m);
  const free = (j: number) => consumedBy[j] === -1;

  // 1) Negation targets: each free negator scopes over the next anchor in its clause (§5.3).
  const negatorsOf = new Map<number, number[]>();
  if (ablation.scope) {
    for (let n = 0; n < tokens.length; n++) {
      const t = tokens[n]!;
      if (t.kind !== "word" || t.protected !== undefined || !free(n) || !pack.negators.has(t.normalized) || quoteOf[n] !== -1) continue;
      const next = tokens[n + 1];
      if (next && next.kind === "word" && free(n + 1) && c.negationBlocker.has(next.normalized) && !boundaryBefore[n + 1]) continue; // "not only"
      let intervening = 0;
      const limit = Math.min(tokens.length, n + 1 + SCAN_TOKEN_CAP);
      for (let j = n + 1; j < limit; j++) {
        if (clauseOf[j] !== clauseOf[n] || boundaryBefore[j]) break;
        const tj = tokens[j]!;
        if (tj.kind === "punctuation" || tj.protected !== undefined) break;
        if (anchorAt.has(j)) {
          negatorsOf.set(j, [...(negatorsOf.get(j) ?? []), n]);
          break;
        }
        if (tj.kind !== "word") continue;
        const w = tj.normalized;
        if (free(j) && pack.negators.has(w)) continue;
        if (free(j) && (c.firstPerson.has(w) || c.secondPerson.has(w) || c.thirdPerson.has(w) || c.coordinator.has(w) || c.contrast.has(w) || c.wh.has(w) || c.conditional.has(w) || c.reporting.has(w))) break;
        if (++intervening > NEGATION_WINDOW) break;
      }
    }
  }

  const state = clauseState(tokens, clauseOf, clauses.length, consumedBy, pack);
  const questionAt = polarQuestions(tokens, clauses, consumedBy, pack);
  const irony = ablation.attribution ? findIronyMarkers(input, protectedSpans, structure) : [];
  const letters = input.replace(/[^\p{L}]/gu, "");
  const shouting = letters.length >= 4 && letters === letters.toUpperCase();
  const out: AnchorScope[] = [];
  const accented = new Set<number>();

  for (const p of protectedAnchors) {
    out.push({ tokenIndex: p.index, endToken: p.index + 1, rule: p.rule, clause: clauseOf[p.index]!, status: "excluded", reason: `protected:${tokens[p.index]!.protected!}`, related: [] });
  }

  for (const m of matches) {
    if (m.kind === "mask") {
      // A mask over an anchor word explains why that word isn't evidence ("Would love an ETA").
      for (let i = m.start; i < m.end; i++) {
        const rule = pack.anchors.get(tokens[i]!.normalized);
        if (rule) out.push({ tokenIndex: i, endToken: i + 1, rule, clause: clauseOf[i]!, status: "excluded", reason: "conventional", related: [rangeSpan(tokens, m.start, m.end, "mask")] });
      }
      continue;
    }
    const k = m.start;
    const rule = m.rule;
    const clause = clauseOf[k]!;
    const clauseStart = clauses[clause]!.firstToken;
    const base: Base = { tokenIndex: k, endToken: m.end, rule, clause };
    // ASCII emoticons (":(", "<3") are anchors since 0.4.0-dev.4, handled like emoji.
    const isEmoji = tokens[k]!.kind === "emoji" || tokens[k]!.kind === "emoticon";

    let attribution: Attribution;
    let pastAt = -1;
    if (ablation.attribution) {
      if (quoteOf[k] !== -1) {
        const q = quotes[quoteOf[k]!]!;
        out.push({ ...base, status: "excluded", reason: "quoted", related: [{ start: q.start, end: q.end, role: "quote" }] });
        continue;
      }
      if (irony.length > 0 && IRONIC_SIGNALS.includes(rule.signal)) {
        out.push({ ...base, status: "excluded", reason: "ironic", related: irony.map((s) => ({ ...s, role: "marker" as const })) });
        continue;
      }
      if (isEmoji || rule.expressive) {
        // An emoji, or an expressive word ("lol", "wtf", "sadly"), is the author's own channel,
        // wherever it sits in the clause (§5.3 chat style).
        attribution = "interjection";
      } else {
        const conditionAt = state.condition[k]!;
        if (conditionAt !== -1) {
          out.push({ ...base, status: "excluded", reason: "hypothetical", related: [span(tokens[conditionAt]!, "condition")] });
          continue;
        }
        let cause = state.determiner[k]!;
        if (rule.stimulus) {
          // The subject is what causes the feeling; the author is the one who has it. Only someone
          // else's words ("she said it's terrifying") make it not the author's.
          const reportedAt = state.reporting[k]!;
          if (reportedAt !== -1) {
            out.push({ ...base, status: "excluded", reason: "reported", related: [span(tokens[reportedAt]!, "subject")] });
            continue;
          }
          attribution = cause !== -1 && state.kindAt[cause] === "self" ? "self" : "deictic";
          // No past-tense halving: "that was hilarious" judges a past thing now, it doesn't
          // report a feeling the author no longer has.
        } else {
          let found = resolveDeterminer(cause === -1 ? undefined : state.kindAt[cause], rule);
          const cl = clauses[clause]!;
          if (found.kind === "none" && cl.contrastToken !== undefined && !cl.hardStart && clause > 0) {
            cause = state.clauseEndDeterminer[clause - 1]!;
            found = resolveDeterminer(cause === -1 ? undefined : state.kindAt[cause], rule);
          }
          if (found.kind === "excluded") {
            out.push({ ...base, status: "excluded", reason: found.reason, related: [span(tokens[cause]!, "subject")] });
            continue;
          } else if (found.kind === "eligible") {
            attribution = found.attribution;
          } else {
            const blockerAt = state.blocker[k]!;
            if (blockerAt !== -1) {
              out.push({ ...base, status: "excluded", reason: "not_self_attributed", related: [span(tokens[blockerAt]!, "subject")] });
              continue;
            }
            if (!rule.standalone) {
              // This cue needs an explicit subject ("I feel let down", not the imperative "let down the blinds").
              out.push({ ...base, status: "excluded", reason: "not_self_attributed", related: [] });
              continue;
            }
            attribution = "interjection";
          }
          // Past tense: a past marker after the subject (or anywhere before a subject-less cue).
          // Surprise is a reaction, nearly always told after the fact: "I was surprised to see it"
          // still expresses it, so it isn't halved (0.4.0-dev.4).
          const pst = state.past[k]!;
          const det = state.determiner[k]!;
          if (pst !== -1 && pst > det && rule.signal !== "surprise") pastAt = pst;
        }
        // Checked after attribution, so "Are you sad?" is still about the addressee.
        const askedAt = questionAt[clause]!;
        if (askedAt !== -1) {
          out.push({ ...base, status: "excluded", reason: "question", related: [span(tokens[askedAt]!, "marker")] });
          continue;
        }
      }
    } else {
      attribution = "self";
    }

    // An outburst isn't in a negator's scope: "I don't know lol" still laughs.
    const negs = rule.expressive ? [] : (negatorsOf.get(k) ?? []);
    if (negs.length >= 2) {
      out.push({ ...base, status: "excluded", reason: "ambiguous_negation", related: negs.map((n) => span(tokens[n]!, "negator")) });
      continue;
    }
    if (negs.length === 1) {
      out.push({ ...base, status: "negated", attribution, negator: negs[0]! });
      continue;
    }

    let degree: { tokenIndex: number; rule: ModifierRule } | undefined;
    let accent: { tokenIndex: number; count: number } | undefined;
    let emphasis: { tokenIndex: number; kind: "caps" | "elongation" } | undefined;
    if (ablation.styling) {
      let words = 0;
      for (let j = k - 1; j >= Math.max(clauseStart, k - SCAN_TOKEN_CAP) && words < DEGREE_WINDOW; j--) {
        if (boundaryBefore[j + 1]) break;
        const tj = tokens[j]!;
        if (tj.kind !== "word") continue;
        if (tj.protected !== undefined || !free(j)) break;
        words++;
        const hit = lookupElongated(pack.modifiers, tj.normalized);
        if (hit) {
          degree = { tokenIndex: j, rule: hit.value };
          if (hit.elongated) emphasis = { tokenIndex: j, kind: "elongation" };
          else if (!shouting && isCaps(tj.value)) emphasis = { tokenIndex: j, kind: "caps" };
          break;
        }
      }
      if (!emphasis && m.elongated) emphasis = { tokenIndex: k, kind: "elongation" };
      if (!emphasis && !shouting && !isEmoji && isCaps(input.slice(tokens[k]!.start, tokens[m.end - 1]!.end))) emphasis = { tokenIndex: k, kind: "caps" };

      for (let j = m.end; j < tokens.length && clauseOf[j] === clause && j <= m.end + SCAN_TOKEN_CAP; j++) {
        const tj = tokens[j]!;
        if (anchorAt.has(j)) break; // a later anchor owns the next "!"
        if (tj.kind === "punctuation" && tj.protected === undefined && tj.value.includes("!") && !accented.has(j)) {
          accented.add(j);
          accent = { tokenIndex: j, count: [...tj.value].filter((ch) => ch === "!").length };
          break;
        }
      }
    }

    out.push({
      ...base,
      status: "eligible",
      attribution,
      ...(pastAt !== -1 ? { past: { tokenIndex: pastAt } } : {}),
      ...(degree ? { degree } : {}),
      ...(accent ? { accent } : {}),
      ...(emphasis ? { emphasis } : {}),
    });
  }

  out.sort((a, b) => a.tokenIndex - b.tokenIndex);
  return { scoped: applyRequirements(out, tokens), masks: matches.filter((m): m is MaskMatch => m.kind === "mask") };
}

/**
 * Conditional cues (0.4.0-dev.2). `exclaimed_corroborated` keeps a cue only if it stands alone
 * (no subject), is followed directly by "!", and another eligible present-tense cue for the same
 * signal is in the message. "Yes! It finally passes 🎉" keeps its "Yes"; "Yes, I'll do it",
 * "Yes." and a bare "Yes!" don't. Corroborators are judged on the main pass only, so two
 * conditional cues can't vouch for each other.
 */
function applyRequirements(scoped: AnchorScope[], tokens: readonly Token[]): AnchorScope[] {
  if (!scoped.some((s) => s.rule.requires !== undefined)) return scoped;
  return scoped.map((s) => {
    if (s.status !== "eligible" || s.rule.requires === undefined) return s;
    if (s.rule.requires === "uncontested") {
      // Swearing as emphasis (0.4.0-dev.4): "fucking amazing" is joy, a lone "fucking hell" is anger.
      const contested = scoped.some((o) => o !== s && o.status === "eligible" && o.rule.signal !== s.rule.signal);
      if (!contested) return s;
      return { tokenIndex: s.tokenIndex, endToken: s.endToken, rule: s.rule, clause: s.clause, status: "excluded", reason: "emphasis", related: [] };
    }
    const next = tokens[s.endToken];
    const exclaimed = next !== undefined && next.kind === "punctuation" && next.protected === undefined && next.value.includes("!");
    const corroborated = scoped.some(
      (o) => o !== s && o.status === "eligible" && o.rule.requires === undefined && o.rule.signal === s.rule.signal && o.past === undefined,
    );
    if (s.attribution === "interjection" && s.past === undefined && exclaimed && corroborated) return s;
    return { tokenIndex: s.tokenIndex, endToken: s.endToken, rule: s.rule, clause: s.clause, status: "excluded", reason: "uncorroborated", related: [] };
  });
}
