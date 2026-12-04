/**
 * Rule-pack schema, validator, and compiler (directive §5.2).
 *
 * Authors write `PackSource` as typed data (`rules/en.ts`). `compilePack` validates it and
 * produces `CompiledPackTables`: plain sorted arrays with no functions, regexes, or prototype
 * tricks. `scripts/compile-pack.mjs` writes those tables to `rules/en.compiled.ts` together with
 * their SHA-256 digest. The runtime imports only the compiled tables, so validation code and
 * examples never reach the browser bundle.
 *
 * The compiler rejects:
 * - duplicate IDs and malformed IDs;
 * - unknown entry types or signals;
 * - empty patterns, and phrases longer than MAX_PHRASE_TOKENS;
 * - pattern tokens that aren't already in normalized form, or that the scanner would not
 *   produce as exactly one word or emoji token (such an entry could never fire);
 * - two entries whose patterns collide after normalization, including an anchor and a
 *   modifier/negator on the same token;
 * - anchor support outside {100, 200, 300}, intensity outside {20, 40, 65}, and modifier
 *   factors that aren't integers or are out of range;
 * - lexical-class words that collide with an anchor, that are unnormalized, or that sit in two
 *   attribution classes at once.
 *
 * There are no regex patterns, so no unbounded expansion is possible.
 */
import { normalizeToken } from "./normalize";
import { scanTokens } from "./scan";
import { EMOTIONS, type Signal } from "./types";

export const MAX_PHRASE_TOKENS = 6;
/** Directive §5.4: weak, ordinary, explicit. */
export const ANCHOR_SUPPORT_CLASSES = [100, 200, 300] as const;
/** Directive §5.4: per-anchor base intensity on a 0–100 scale. */
export const ANCHOR_INTENSITY_CLASSES = [20, 40, 65] as const;
export const MODIFIER_FACTOR_RANGE = [1, 400] as const;

export type PackEntryType = "anchor" | "intensifier" | "diminisher" | "negator" | "mask";

/**
 * English function-word classes the attribution and scope rules read. They live in the pack
 * because they're locale data, not engine logic.
 */
export const LEXICAL_CLASSES = [
  "firstPerson",
  "secondPerson",
  "thirdPerson",
  "possessive",
  "reporting",
  "deictic",
  "conditional",
  "contrast",
  "coordinator",
  "wh",
  "prefix",
  "negationBlocker",
  "past",
  "questionOpener",
] as const;
export type LexicalClass = (typeof LEXICAL_CLASSES)[number];

/** A word may appear in at most one of these, since each one decides attribution differently. */
const EXCLUSIVE_CLASSES: readonly LexicalClass[] = [
  "firstPerson",
  "secondPerson",
  "thirdPerson",
  "possessive",
  "reporting",
  "deictic",
  "conditional",
  "contrast",
  "coordinator",
  "wh",
];

/**
 * A condition an anchor must meet to count (0.4.0-dev.2). Otherwise it's excluded as
 * `uncorroborated`.
 * - `exclaimed_corroborated`: a subject-less cue followed directly by "!", in a message with
 *   another eligible present-tense cue for the same signal. For words that are usually
 *   ordinary acknowledgements ("Yes! It finally passes 🎉" vs "Yes, I'll do it").
 * - `uncontested` (0.4.0-dev.4): counts only when no other eligible cue in the message has a
 *   different signal; otherwise it's excluded as `emphasis`. For swearing, which is anger on its
 *   own and emphasis next to another feeling ("fucking amazing").
 */
export type AnchorRequirement = "exclaimed_corroborated" | "uncontested";
export const ANCHOR_REQUIREMENTS: readonly AnchorRequirement[] = ["exclaimed_corroborated", "uncontested"];

export interface PackEntrySource {
  /** Stable, unique, e.g. `en.joy.happy`, `en.mod.very`, `en.neg.not`. */
  readonly id: string;
  readonly type: PackEntryType;
  /** Normalized token sequence, 1..MAX_PHRASE_TOKENS tokens. */
  readonly pattern: readonly string[];
  /** Required for anchors and forbidden otherwise. */
  readonly signal?: Signal;
  /** Anchors: support class (100/200/300). Modifiers: factor ×100 (125 = ×1.25). Negators: omitted. */
  readonly strength?: number;
  /** Anchors only: base intensity class (20/40/65). */
  readonly intensity?: number;
  /**
   * Anchors only. If true, a deictic evaluation ("that's sad", "this is amazing") counts as the
   * author's own. Leave it false for words that describe things ("it's broken").
   */
  readonly evaluative?: boolean;
  /**
   * Anchors only (0.4.0-dev.3). The word describes what CAUSES the feeling, not the person who
   * has it ("terrifying", "hilarious", "idiot", "sucks"), so the feeling is the author's whatever
   * the subject: "this is terrifying", "the video was terrifying", "you're hilarious", "he's an
   * idiot". Quotation, reported speech, hypotheticals, negation and tense still apply.
   */
  readonly stimulus?: boolean;
  /**
   * Anchors only (0.4.0-dev.3). A word that is the author's own outburst wherever it sits in the
   * clause, the way an emoji is: laughter ("lol", "haha"), swearing ("wtf"), speaker adverbs
   * ("sadly"). Subjects don't attribute it to anyone else, and negators don't scope over it
   * ("I don't know lol" still laughs). Quotation and irony markers still apply.
   */
  readonly expressive?: boolean;
  /**
   * Anchors only. If false, the cue needs an explicit subject: it can't stand alone as a
   * subject-less expression ("let down" must not fire on the imperative "let down the blinds").
   * Defaults to true.
   */
  readonly standalone?: boolean;
  /**
   * Masks only (0.4.0-dev.4). The mask may match across a comma or dash inside one clause, so
   * "sorry, wrong chat" is covered by `sorry wrong`. Phrases never cross a comma.
   */
  readonly acrossComma?: boolean;
  /** Anchors only: a condition the cue must meet to count. See `AnchorRequirement`. */
  readonly requires?: AnchorRequirement;
  /**
   * Ranks matches that start on the same token with the same length (higher wins). Longest
   * match wins first; then priority; then rule ID (§5.2). Defaults to 0.
   */
  readonly priority?: number;
  /** Where the entry came from, e.g. `foundation-0.1.0` or `curated-slice-2`. */
  readonly provenance: string;
  /** `fires`: texts where this entry must produce an eligible anchor. `withholds`: texts where it must not. Checked in tests. */
  readonly examples?: { readonly fires?: readonly string[]; readonly withholds?: readonly string[] };
  readonly notes?: string;
}

export interface PackSource {
  readonly id: string;
  readonly version: string;
  readonly locale: string;
  readonly entries: readonly PackEntrySource[];
  readonly classes: Readonly<Record<LexicalClass, readonly string[]>>;
}

/**
 * How an anchor's subject decides whose feeling it is, compiled into one slot:
 * 0 the subject's own state ("I'm sad"), 1 evaluative (a deictic "that's sad" also counts),
 * 2 stimulus (any subject; the feeling is the author's), 3 expressive (the author's own outburst).
 * Packs compiled before 0.4.0-dev.3 only use 0 and 1.
 */
export type AnchorMode = 0 | 1 | 2 | 3;
/** `[normalizedToken, ruleId, signal, support, intensity, mode, standalone(0|1)]`, sorted by token. */
export type CompiledAnchor = readonly [string, string, Signal, number, number, AnchorMode, 0 | 1];
/** `[normalizedToken, ruleId, "intensifier" | "diminisher", factor×100]`, sorted by token. */
export type CompiledModifier = readonly [string, string, "intensifier" | "diminisher", number];
/** `[normalizedToken, ruleId]`, sorted by token. */
export type CompiledNegator = readonly [string, string];
/** `[normalizedTokens, ruleId, signal, support, intensity, mode, priority, standalone]`, sorted by joined pattern. */
export type CompiledPhrase = readonly [readonly string[], string, Signal, number, number, AnchorMode, number, 0 | 1];
/** `[normalizedTokens, ruleId, priority, acrossComma]`: an exception whose span can't act as evidence, sorted by joined pattern. */
export type CompiledMask = readonly [readonly string[], string, number, 0 | 1];
/** `[ruleId, requirement]` for the anchors that carry one, sorted by rule ID. */
export type CompiledRequirement = readonly [string, AnchorRequirement];

export interface CompiledPackTables {
  readonly id: string;
  readonly version: string;
  readonly locale: string;
  readonly anchors: readonly CompiledAnchor[];
  readonly modifiers: readonly CompiledModifier[];
  readonly negators: readonly CompiledNegator[];
  readonly phrases: readonly CompiledPhrase[];
  readonly masks: readonly CompiledMask[];
  /** Absent in packs compiled before 0.4.0-dev.2 (none of their anchors carry a condition). */
  readonly requirements?: readonly CompiledRequirement[];
  readonly classes: Readonly<Record<LexicalClass, readonly string[]>>;
}

export class PackError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`invalid rule pack:\n  - ${problems.join("\n  - ")}`);
    this.name = "PackError";
  }
}

const ID = /^[a-z]{2}(?:\.[a-z0-9_]+){2,}$/;
const SIGNALS = new Set<string>(EMOTIONS.filter((e) => e !== "neutral"));
const TYPES = new Set<string>(["anchor", "intensifier", "diminisher", "negator", "mask"]);

function scansAsOneToken(token: string): boolean {
  const tokens = scanTokens(token);
  return tokens.length === 1 && tokens[0]!.start === 0 && tokens[0]!.end === token.length && (tokens[0]!.kind === "word" || tokens[0]!.kind === "emoji" || tokens[0]!.kind === "emoticon");
}

/** An ASCII emoticon such as ":D" keeps its case: the scanner doesn't normalize emoticons. */
function isEmoticon(token: string): boolean {
  const tokens = scanTokens(token);
  return tokens.length === 1 && tokens[0]!.kind === "emoticon" && tokens[0]!.end === token.length;
}

function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function checkToken(token: unknown, at: string, problems: string[]): token is string {
  if (typeof token !== "string" || token.length === 0) {
    problems.push(`${at}: empty token`);
    return false;
  }
  if (!isEmoticon(token) && normalizeToken(token) !== token) {
    problems.push(`${at}: token ${JSON.stringify(token)} is not normalized (expected ${JSON.stringify(normalizeToken(token))})`);
    return false;
  }
  if (!scansAsOneToken(token)) {
    problems.push(`${at}: token ${JSON.stringify(token)} is not a single scanner token, so it could never match`);
    return false;
  }
  return true;
}

export function compilePack(source: PackSource): CompiledPackTables {
  const problems: string[] = [];
  const ids = new Set<string>();
  const claimedBy = new Map<string, string>(); // joined normalized pattern -> entry id

  const anchors: CompiledAnchor[] = [];
  const modifiers: CompiledModifier[] = [];
  const negators: CompiledNegator[] = [];
  const phrases: CompiledPhrase[] = [];
  const masks: CompiledMask[] = [];
  const requirements: CompiledRequirement[] = [];

  if (!ID.test(`${source.id}.x`)) problems.push(`pack id "${source.id}" is malformed`);

  for (const entry of source.entries) {
    const at = `entry ${JSON.stringify(entry.id)}`;
    if (!ID.test(entry.id)) problems.push(`${at}: malformed id`);
    if (ids.has(entry.id)) problems.push(`${at}: duplicate id`);
    ids.add(entry.id);

    if (!TYPES.has(entry.type)) {
      problems.push(`${at}: unknown type ${JSON.stringify(entry.type)}`);
      continue;
    }
    if (!entry.provenance) problems.push(`${at}: missing provenance`);

    const pattern = entry.pattern;
    if (!Array.isArray(pattern) || pattern.length === 0) {
      problems.push(`${at}: empty pattern`);
      continue;
    }
    if (pattern.length > MAX_PHRASE_TOKENS) problems.push(`${at}: pattern has ${pattern.length} tokens (max ${MAX_PHRASE_TOKENS})`);
    if (pattern.length > 1 && entry.type !== "anchor" && entry.type !== "mask") problems.push(`${at}: only anchors and masks may be phrases`);
    const priority = entry.priority ?? 0;
    if (!Number.isInteger(priority) || priority < 0 || priority > 9) problems.push(`${at}: priority must be an integer in [0, 9]`);

    let tokensOk = true;
    for (const token of pattern) tokensOk = checkToken(token, at, problems) && tokensOk;
    if (!tokensOk) continue;

    const key = pattern.join(" ");
    const owner = claimedBy.get(key);
    if (owner !== undefined) problems.push(`${at}: pattern "${key}" collides with ${owner}`);
    else claimedBy.set(key, entry.id);

    if (entry.acrossComma !== undefined && entry.type !== "mask") problems.push(`${at}: only masks may match across a comma`);
    if (entry.type === "anchor") {
      if (entry.signal === undefined || !SIGNALS.has(entry.signal)) problems.push(`${at}: anchor needs a known signal, got ${JSON.stringify(entry.signal)}`);
      if (!(ANCHOR_SUPPORT_CLASSES as readonly number[]).includes(entry.strength as number)) {
        problems.push(`${at}: anchor strength must be one of ${ANCHOR_SUPPORT_CLASSES.join("/")}`);
      }
      if (!(ANCHOR_INTENSITY_CLASSES as readonly number[]).includes(entry.intensity as number)) {
        problems.push(`${at}: anchor intensity must be one of ${ANCHOR_INTENSITY_CLASSES.join("/")}`);
      }
      const modes = [entry.evaluative, entry.stimulus, entry.expressive].filter(Boolean).length;
      if (modes > 1) problems.push(`${at}: an anchor is at most one of evaluative, stimulus, expressive`);
      const mode: AnchorMode = entry.expressive ? 3 : entry.stimulus ? 2 : entry.evaluative ? 1 : 0;
      const row = [entry.signal as Signal, entry.strength as number, entry.intensity as number, mode] as const;
      const standalone = entry.standalone === false ? 0 : 1;
      if (entry.requires !== undefined) {
        if (!ANCHOR_REQUIREMENTS.includes(entry.requires)) problems.push(`${at}: unknown requirement ${JSON.stringify(entry.requires)}`);
        else requirements.push([entry.id, entry.requires]);
      }
      if (pattern.length === 1) {
        if (entry.priority !== undefined) problems.push(`${at}: priority applies to phrases only`);
        anchors.push([pattern[0]!, entry.id, ...row, standalone]);
      } else phrases.push([[...pattern], entry.id, ...row, priority, standalone]);
    } else if (entry.type === "mask") {
      if (entry.signal !== undefined || entry.strength !== undefined || entry.intensity !== undefined || entry.requires !== undefined) problems.push(`${at}: masks carry no signal, strength, intensity, or requirement`);
      if (entry.evaluative !== undefined || entry.stimulus !== undefined || entry.expressive !== undefined) problems.push(`${at}: masks carry no attribution mode`);
      if (entry.acrossComma && pattern.length < 2) problems.push(`${at}: acrossComma needs a pattern of two or more tokens`);
      masks.push([[...pattern], entry.id, priority, entry.acrossComma ? 1 : 0]);
    } else {
      if (entry.signal !== undefined) problems.push(`${at}: only anchors carry a signal`);
      if (entry.intensity !== undefined || entry.evaluative !== undefined || entry.stimulus !== undefined || entry.expressive !== undefined || entry.standalone !== undefined) {
        problems.push(`${at}: only anchors carry intensity/evaluative/stimulus/expressive/standalone`);
      }
      if (entry.requires !== undefined) problems.push(`${at}: only anchors carry a requirement`);
      if (entry.type === "negator") {
        if (entry.strength !== undefined) problems.push(`${at}: negators carry no strength`);
        negators.push([pattern[0]!, entry.id]);
      } else {
        const s = entry.strength;
        if (!Number.isInteger(s) || (s as number) < MODIFIER_FACTOR_RANGE[0] || (s as number) > MODIFIER_FACTOR_RANGE[1]) {
          problems.push(`${at}: modifier factor must be an integer in [${MODIFIER_FACTOR_RANGE.join(", ")}]`);
        }
        if (entry.type === "intensifier" && (s as number) <= 100) problems.push(`${at}: an intensifier factor must exceed 100`);
        if (entry.type === "diminisher" && (s as number) >= 100) problems.push(`${at}: a diminisher factor must be below 100`);
        modifiers.push([pattern[0]!, entry.id, entry.type, s as number]);
      }
    }
  }

  // Lexical classes.
  const classes = {} as Record<LexicalClass, string[]>;
  const exclusiveOwner = new Map<string, LexicalClass>();
  const anchorTokens = new Set(anchors.map((a) => a[0]));
  for (const name of LEXICAL_CLASSES) {
    const list = source.classes?.[name];
    if (!Array.isArray(list)) {
      problems.push(`class ${name}: missing`);
      classes[name] = [];
      continue;
    }
    const seen = new Set<string>();
    for (const word of list) {
      const at = `class ${name}`;
      if (!checkToken(word, at, problems)) continue;
      if (seen.has(word)) problems.push(`${at}: duplicate ${JSON.stringify(word)}`);
      seen.add(word);
      if (anchorTokens.has(word)) problems.push(`${at}: ${JSON.stringify(word)} is also an anchor`);
      if (EXCLUSIVE_CLASSES.includes(name)) {
        const prior = exclusiveOwner.get(word);
        if (prior) problems.push(`${at}: ${JSON.stringify(word)} is already in ${prior}`);
        else exclusiveOwner.set(word, name);
      }
    }
    classes[name] = [...seen].sort(byCodeUnits);
  }
  for (const name of Object.keys(source.classes ?? {})) {
    if (!(LEXICAL_CLASSES as readonly string[]).includes(name)) problems.push(`class ${name}: unknown`);
  }

  if (problems.length > 0) throw new PackError(problems);

  return {
    id: source.id,
    version: source.version,
    locale: source.locale,
    anchors: anchors.sort((a, b) => byCodeUnits(a[0], b[0])),
    modifiers: modifiers.sort((a, b) => byCodeUnits(a[0], b[0])),
    negators: negators.sort((a, b) => byCodeUnits(a[0], b[0])),
    phrases: phrases.sort((a, b) => byCodeUnits(a[0].join(" "), b[0].join(" "))),
    masks: masks.sort((a, b) => byCodeUnits(a[0].join(" "), b[0].join(" "))),
    // Only present when used, so packs without conditions compile to exactly the same tables.
    ...(requirements.length ? { requirements: requirements.sort((a, b) => byCodeUnits(a[0], b[0])) } : {}),
    classes,
  };
}
