/**
 * Runtime lookups over a compiled pack. Every untrusted lookup (any key derived from user
 * text) goes through a `Map` or `Set`, never a plain object, so "constructor", "valueOf",
 * "__proto__", and friends can't resolve to inherited properties (directive §5.2, §2).
 */
import { LEXICAL_CLASSES, type AnchorRequirement, type CompiledPackTables, type LexicalClass } from "./pack";
import type { Signal } from "./types";

export interface AnchorRule {
  readonly ruleId: string;
  readonly signal: Signal;
  /** Support class: 100 / 200 / 300. */
  readonly strength: number;
  /** Base intensity class: 20 / 40 / 65. */
  readonly intensity: number;
  readonly evaluative: boolean;
  /** Any subject is the cause, and the feeling is the author's (see `PackEntrySource.stimulus`). */
  readonly stimulus: boolean;
  /** The author's own outburst wherever it sits, like an emoji (see `PackEntrySource.expressive`). */
  readonly expressive: boolean;
  /** False when the cue needs an explicit subject and can't stand alone as an interjection. */
  readonly standalone: boolean;
  /** A condition the cue must meet to count (see `AnchorRequirement`). */
  readonly requires?: AnchorRequirement;
}

export interface ModifierRule {
  readonly ruleId: string;
  readonly kind: "intensifier" | "diminisher";
  /** Integer factor ×100 (125 = ×1.25). */
  readonly factor: number;
}

/** A multi-token anchor or a mask, indexed by its first token. */
export interface PhraseCandidate {
  readonly tokens: readonly string[];
  readonly kind: "anchor" | "mask";
  readonly ruleId: string;
  readonly priority: number;
  /** Present for anchors. */
  readonly rule?: AnchorRule;
  /** Masks only: may match across a comma or dash within one clause (0.4.0-dev.4). */
  readonly acrossComma?: boolean;
}

export interface PackLookups {
  readonly id: string;
  readonly anchors: ReadonlyMap<string, AnchorRule>;
  readonly modifiers: ReadonlyMap<string, ModifierRule>;
  readonly negators: ReadonlyMap<string, string>;
  /** First normalized token → candidates, ordered longest first, then priority, then rule ID. */
  readonly phrases: ReadonlyMap<string, readonly PhraseCandidate[]>;
  readonly classes: Readonly<Record<LexicalClass, ReadonlySet<string>>>;
}

const modeFlags = (mode: number) => ({ evaluative: mode === 1, stimulus: mode === 2, expressive: mode === 3 });

export function buildLookups(tables: CompiledPackTables): PackLookups {
  const classes = {} as Record<LexicalClass, ReadonlySet<string>>;
  for (const name of LEXICAL_CLASSES) classes[name] = new Set(tables.classes[name]);

  const requirementOf = new Map(tables.requirements ?? []);
  const withRequirement = (rule: AnchorRule): AnchorRule => {
    const requires = requirementOf.get(rule.ruleId);
    return requires === undefined ? rule : { ...rule, requires };
  };
  const byFirst = new Map<string, PhraseCandidate[]>();
  const add = (c: PhraseCandidate) => {
    const list = byFirst.get(c.tokens[0]!) ?? [];
    list.push(c);
    byFirst.set(c.tokens[0]!, list);
  };
  for (const [tokens, ruleId, signal, strength, intensity, mode, priority, standalone] of tables.phrases) {
    add({ tokens, kind: "anchor", ruleId, priority, rule: withRequirement({ ruleId, signal, strength, intensity, ...modeFlags(mode), standalone: standalone === 1 }) });
  }
  for (const [tokens, ruleId, priority, acrossComma] of tables.masks) add({ tokens, kind: "mask", ruleId, priority, ...(acrossComma === 1 ? { acrossComma: true } : {}) });
  for (const list of byFirst.values()) {
    list.sort((a, b) => b.tokens.length - a.tokens.length || b.priority - a.priority || (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0));
  }

  return {
    id: tables.id,
    anchors: new Map(tables.anchors.map(([token, ruleId, signal, strength, intensity, mode, standalone]) => [token, withRequirement({ ruleId, signal, strength, intensity, ...modeFlags(mode), standalone: standalone === 1 })])),
    modifiers: new Map(tables.modifiers.map(([token, ruleId, kind, factor]) => [token, { ruleId, kind, factor }])),
    negators: new Map(tables.negators.map(([token, ruleId]) => [token, ruleId])),
    phrases: byFirst,
    classes,
  };
}

/**
 * Elongation recovery (§5.3 "chat style"): "sooo" → "so", "happyyyy" → "happy". Only runs of
 * three or more identical letters are collapsed, to one or two letters, and only an exact pack
 * entry is accepted. "class" or "too" are never stripped, and nothing is guessed.
 */
export function lookupElongated<T>(map: ReadonlyMap<string, T>, word: string): { value: T; elongated: boolean } | undefined {
  const exact = map.get(word);
  if (exact !== undefined) return { value: exact, elongated: false };
  if (!/(\p{L})\1\1/u.test(word)) return undefined;
  for (const collapsed of [word.replace(/(\p{L})\1{2,}/gu, "$1"), word.replace(/(\p{L})\1{2,}/gu, "$1$1")]) {
    const hit = map.get(collapsed);
    if (hit !== undefined) return { value: hit, elongated: true };
  }
  return undefined;
}
