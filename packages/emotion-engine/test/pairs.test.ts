/**
 * Slice 3 exit check: "All six labels have explicit positives, negatives and pair tests."
 *
 * For every label: a direct positive, its negation, a quoted speaker, someone else, a
 * hypothetical, an intensity ordering (diminished < plain < intensified), and the §1
 * decision-boundary pair for that label. Then the mechanism tests for phrases, masks, tense,
 * irony, emphasis, and the bounded trace.
 *
 * These sentences are functional fixtures, not evaluation data (see requirements.md, Provenance).
 */
import { describe, expect, it } from "vitest";
import smokeDoc from "../fixtures/smoke.json";
import { evaluatePairs } from "../scripts/lib/predicates.mjs";
import { analyze, describeDecision, SIGNALS, type Signal } from "../src/index";
import { minimalPairsDoc, smokeText } from "./fixtures";

const decision = (t: string) => analyze(t).decision!;
const label = (t: string) => describeDecision(analyze(t).decision);
const intensity = (t: string) => analyze(t).rendering.intensity;

/** `{w}` is a cue word for the label that takes "I’m {w}". */
const FAMILY: Record<Signal, { w: string; boundary: [positive: string, negative: string] }> = {
  joy: { w: "happy", boundary: ["Yes! It finally passes, I’m so happy 🎉", "It passes"] },
  affection: { w: "smitten", boundary: ["I love you", "Would love an ETA"] },
  sadness: { w: "sad", boundary: ["I’m heartbroken", "The build is broken."] },
  anger: { w: "furious", boundary: ["I’m so annoyed", "THE BUILD FAILED AGAIN!!!"] },
  fear: { w: "worried", boundary: ["I’m worried about this release", "set the worried flag"] },
  surprise: { w: "shocked", boundary: ["I’m shocked", "The surprise is at 8"] },
};
// Affection has no "I’m {adjective}" cue in the pack, so its rows use "I love it" forms instead.
const SELF = (s: Signal, w: string) => (s === "affection" ? "I love it" : `I’m ${w}`);
const NEG = (s: Signal, w: string) => (s === "affection" ? "I don’t love it" : `I’m not ${w}`);
const QUOTED = (s: Signal, w: string) => `She said “${SELF(s, w)}”`;
const OTHER = (s: Signal, w: string) => (s === "affection" ? "She loves it" : `She’s ${w}`);
const IF = (s: Signal, w: string) => `If ${SELF(s, w).replace("I’m", "I were")}, I’d say so`;
const DIM = (s: Signal, w: string) => (s === "affection" ? "I kinda love it" : `I’m slightly ${w}`);
const INT = (s: Signal, w: string) => (s === "affection" ? "I really love it!" : `I’m extremely ${w}!`);

describe.each(SIGNALS.map((s) => [s] as const))("%s: positives, negatives, pairs", (s) => {
  const { w, boundary } = FAMILY[s];
  it("direct self-report → expressed", () => expect(decision(SELF(s, w))).toEqual({ kind: "expressed", primary: s, secondary: [] }));
  it("negated → withheld, never an opposite label", () => expect(decision(NEG(s, w))).toEqual({ kind: "abstained", reason: "negated" }));
  it("quoted speaker → withheld", () => expect(decision(QUOTED(s, w))).toEqual({ kind: "abstained", reason: "quoted_or_reported" }));
  it("someone else → not the author's reading", () => expect(decision(OTHER(s, w)).kind).toBe("abstained"));
  it("hypothetical → not asserted", () => expect(decision(IF(s, w)).kind).toBe("abstained"));
  it("diminished < plain < intensified on intensity, same label", () => {
    expect([decision(DIM(s, w)), decision(INT(s, w))].map((d) => d.kind === "expressed" && d.primary)).toEqual([s, s]);
    expect(intensity(DIM(s, w))).toBeLessThan(intensity(SELF(s, w)));
    expect(intensity(SELF(s, w))).toBeLessThan(intensity(INT(s, w)));
  });
  it(`§1 decision boundary: “${boundary[0]}” vs “${boundary[1]}”`, () => {
    const pos = decision(boundary[0]);
    expect(pos.kind === "expressed" && pos.primary).toBe(s);
    expect(decision(boundary[1]).kind).toBe("abstained");
  });
});

describe("§8 minimal pairs added in Slice 3", () => {
  it("“That was sick” stays uncertain; “I’m sick of waiting” is a reviewed anger phrase", () => {
    expect(decision("That was sick").kind).toBe("abstained");
    expect(label("I’m sick of waiting")).toBe("Anger");
  });
  it("“😭” alone is ambiguous; “I’m laughing so hard 😭” is supported amusement", () => {
    expect(decision("😭")).toEqual({ kind: "abstained", reason: "ordinary" });
    expect(label("I’m laughing so hard 😭")).toBe("Joy");
  });
  it("“yay 🎉” celebrates; “run deploy 🎉” is only a possible cue; “run deploy” is ordinary", () => {
    const yay = analyze("yay 🎉");
    expect([describeDecision(yay.decision), yay.confidence]).toEqual(["Joy", "high"]);
    expect(decision("run deploy 🎉")).toEqual({ kind: "abstained", reason: "weak" });
    expect(decision("run deploy")).toEqual({ kind: "abstained", reason: "ordinary" });
    expect(decision("see https://x.io/🎉").kind).toBe("abstained");
  });
  it("“I like the fix” and “Great, another outage /s” never become anger", () => {
    for (const t of ["I like the fix", "Great, another outage /s", "Great, another outage"]) expect(analyze(t).emotion).not.toBe("anger");
  });
  it("I’m thrilled she won, but she looks worried → the author's joy only", () => {
    const r = analyze("I’m thrilled she won, but she looks worried");
    expect(r.decision).toEqual({ kind: "expressed", primary: "joy", secondary: [] });
    expect(r.exclusions!.map((x) => `${x.token}:${x.reason}`)).toEqual(["worried:other_experiencer"]);
  });
});

describe("phrases and masks (§5.2)", () => {
  it("matches the longest phrase and consumes its tokens", () => {
    const r = analyze("I’m over the moon about it");
    expect(r.evidence.map((e) => [e.token, e.ruleId])).toEqual([["over the moon", "en.joy.over_moon"]]);
    const e = r.evidence[0]!;
    expect("I’m over the moon about it".slice(e.span!.start, e.span!.end)).toBe("over the moon");
  });
  it("a phrase containing a negator isn't negated by it (“can’t wait”)", () => {
    expect(label("I can’t wait!")).toBe("Joy");
    expect(label("I can’t believe it")).toBe("Surprise");
  });
  it("a negator before a phrase negates the phrase", () => {
    expect(decision("I don’t miss you")).toEqual({ kind: "abstained", reason: "negated" });
  });
  it("a phrase never crosses a clause boundary or a quotation edge", () => {
    expect(analyze("I’m over. The moon is out").evidence).toEqual([]);
    // The phrase "miss you" doesn't match across the quote; since 0.4.0-dev.3 the bare "I miss" is its own cue.
    expect(analyze("I miss “you”").evidence.map((e) => e.token)).toEqual(["miss"]);
  });
  it("a mask explains why a cue word isn't evidence, with the mask span", () => {
    const s = "Would love an ETA";
    const x = analyze(s).exclusions![0]!;
    expect([x.token, x.reason]).toEqual(["love", "conventional"]);
    expect(x.related!.map((r) => [s.slice(r.start, r.end), r.role])).toEqual([["Would love", "mask"]]);
    expect(label("happy to help!")).toBe("No clear signal");
    expect(label("I’m happy to help, and so excited!")).toBe("Joy");
  });
  it("“Did you miss your train?” matches nothing", () => {
    expect(analyze("Did you miss your train?").evidence).toEqual([]);
  });
});

describe("tense, irony, and emphasis (§5.3)", () => {
  it("a past self-report keeps half its support and can't dominate a present cue", () => {
    const r = analyze("I was angry; now I’m relieved");
    // The past "angry" is halved (200 → 100, below the 150 floor). The present "relieved" (0.4.0-dev.2) is read.
    expect(r.evidence.map((e) => `${e.token}:${e.rule}:${e.delta}`)).toEqual(["angry:lexicon:2", "was:tense:-1", "relieved:lexicon:2"]);
    expect(r.decision).toEqual({ kind: "expressed", primary: "joy", secondary: [] });
    expect(decision("I was angry, but now I’m happy")).toEqual({ kind: "expressed", primary: "joy", secondary: [] });
    // "I was told I’m sad": the past marker comes before the subject of the cue, so it isn't past.
    expect(label("I was told I’m sad")).toBe("Sadness");
  });
  it("an explicit /s withholds literal positive cues and never inverts them", () => {
    const r = analyze("Love this for us /s");
    expect(r.decision).toEqual({ kind: "abstained", reason: "ambiguous" });
    expect(r.exclusions!.map((x) => x.reason)).toEqual(["ironic"]);
    expect(label("I love this /s but I’m actually furious")).toBe("Anger");
    expect(label("I love paths like a/s/b")).toBe("Affection");
  });
  it("capitals and elongation raise intensity only; shouting the whole message doesn't", () => {
    const plain = analyze("I’m so sad");
    for (const t of ["I’m SO sad", "I’m sooo sad", "I’m so SAD"]) {
      const r = analyze(t);
      expect({ t, support: r.scores.sadness, more: r.rendering.intensity > plain.rendering.intensity }).toEqual({ t, support: plain.scores.sadness, more: true });
    }
    expect(analyze("I’M SO SAD").rendering.intensity).toBe(plain.rendering.intensity);
    expect(analyze("API CPU GPU").decision).toEqual({ kind: "abstained", reason: "ordinary" });
  });
  it("elongation recovers a verified root only", () => {
    expect(label("yayyyy")).toBe("Joy");
    expect(analyze("classsss").evidence).toEqual([]);
  });
});

describe("fixtures/minimal-pairs.json (directive-sourced pairs; eval:typelex ablates these)", () => {
  const outcomes = evaluatePairs(minimalPairsDoc.cases, smokeText, analyze);
  it("every member references a directive item", () => {
    for (const c of minimalPairsDoc.cases) for (const m of c.members) expect(smokeDoc.items.find((s) => s.id === m.item)?.origin).toBe("directive");
  });
  it.each(outcomes.filter((o) => !o.knownGap).map((o) => [o.id, o] as const))("%s holds", (_, o) => expect(o).toMatchObject({ holds: true }));
  it.each(outcomes.filter((o) => o.knownGap).map((o) => [o.id, o] as const))("%s is a declared known gap and still fails (move it out when fixed)", (_, o) => expect(o.holds).toBe(false));
});

describe("bounded trace (§7: 64 visible records with explicit omitted counts)", () => {
  it("keeps at most 64 lines, keeps the decision's anchors, and still reconciles exactly", () => {
    const text = `${"I’m sad. ".repeat(90)}I’m so happy!`;
    const r = analyze(text);
    expect(r.evidence.length).toBeLessThanOrEqual(64);
    expect(r.omitted!.count).toBe(r.trace!.events.length - r.evidence.length);
    for (const l of SIGNALS) {
      const shown = r.evidence.filter((e) => e.emotion === l).reduce((a, e) => a + Math.round(e.delta * 100), 0);
      const hidden = Math.round((r.omitted!.byLabel[l] ?? 0) * 100);
      expect({ l, total: shown + hidden }).toEqual({ l, total: Math.round(r.scores[l] * 100) });
    }
    const primary = r.decision!.kind === "expressed" ? r.decision!.primary : r.decision!.kind === "mixed" ? r.decision!.candidates[0]! : null;
    if (primary) expect(r.evidence.some((e) => e.emotion === primary && e.rule === "lexicon")).toBe(true);
  });
  it("short messages have no omitted field", () => {
    expect(analyze("I’m sad").omitted).toBeUndefined();
  });
});

describe("stimulus and expressive cues (0.4.0-dev.3)", () => {
  it("an opinion word counts for the author whatever its subject, and past tense doesn't halve it", () => {
    expect(decision("the video was funny")).toEqual({ kind: "expressed", primary: "joy", secondary: [] });
    expect(decision("this traffic sucks")).toEqual({ kind: "expressed", primary: "anger", secondary: [] });
    expect(intensity("that was hilarious")).toBe(intensity("that is hilarious"));
  });
  it("an opinion word is withheld when reported, negated, or hypothetical", () => {
    expect(decision("she said it was terrifying").kind).toBe("abstained");
    expect(decision("it’s not funny").kind).toBe("abstained");
    expect(decision("if it’s scary I’ll leave").kind).toBe("abstained");
  });
  it("an outburst is the author's own, like an emoji, wherever it sits", () => {
    expect(decision("they forgot again lol")).toEqual({ kind: "expressed", primary: "joy", secondary: [] });
    expect(decision("wtf is this")).toEqual({ kind: "expressed", primary: "anger", secondary: [] });
    const r = analyze("she’s late again lol");
    expect(r.trace!.anchors.find((a) => a.ruleId === "en.joy.lol")?.attribution).toBe("interjection");
  });
  it("an outburst inside quotes is still someone else's words", () => {
    expect(decision("he typed “lol”").kind).not.toBe("expressed");
  });
});

describe("questions, apologies, swearing and emoticons (0.4.0-dev.4)", () => {
  it("a yes/no question asks rather than expresses; other questions still can", () => {
    for (const t of ["is it scary?", "was the movie fun?", "but is it fun?"]) {
      const r = analyze(t);
      expect(r.decision!.kind).toBe("abstained");
      expect(r.exclusions!.map((x) => x.reason)).toEqual(["question"]);
    }
    // Attribution comes first: "Are you sad?" is about the addressee.
    expect(analyze("Are you sad?").exclusions!.map((x) => x.reason)).toEqual(["addressee"]);
    expect(decision("why is this so funny?")).toEqual({ kind: "expressed", primary: "joy", secondary: [] });
    expect(decision("I’m so sad. Is it over?")).toEqual({ kind: "expressed", primary: "sadness", secondary: [] });
  });
  it("an apology opener is masked across its comma; sympathy isn't", () => {
    for (const t of ["sorry, wrong chat", "sorry, I meant Tuesday", "sorry, I’m late"]) expect(decision(t).kind).toBe("abstained");
    expect(decision("sorry for your loss")).toEqual({ kind: "expressed", primary: "sadness", secondary: [] });
    // Only masks marked acrossComma do it: "No way, I can't believe it" is still surprise.
    expect(decision("No way, I can’t believe it")).toEqual({ kind: "expressed", primary: "surprise", secondary: [] });
  });
  it("swearing is anger on its own and emphasis beside another feeling", () => {
    expect(decision("are you fucking kidding me")).toEqual({ kind: "expressed", primary: "anger", secondary: [] });
    expect(decision("that’s fucking amazing")).toEqual({ kind: "expressed", primary: "joy", secondary: [] });
    expect(analyze("fucking love this").exclusions!.map((x) => x.reason)).toEqual(["emphasis"]);
    expect(decision("fucking idiot")).toEqual({ kind: "expressed", primary: "anger", secondary: [] });
    // Before a positive word that isn't a cue, a mask keeps it from reading as anger.
    expect(decision("that’s fucking great").kind).toBe("abstained");
  });
  it("ASCII emoticons are weak cues, like emoji; a tear asserts", () => {
    expect(decision("so tired :(")).toEqual({ kind: "abstained", reason: "weak" });
    expect(decision("missed the last train :'(")).toEqual({ kind: "expressed", primary: "sadness", secondary: [] });
    expect(analyze("haha :D").trace!.anchors.map((a) => a.ruleId)).toEqual(["en.joy.haha", "en.joy.emoticon_grin"]);
  });
  it("past-tense surprise isn't halved", () => {
    expect(intensity("I was surprised to see him")).toBe(intensity("I’m surprised to see him"));
    expect(decision("I was surprised to see him")).toEqual({ kind: "expressed", primary: "surprise", secondary: [] });
  });
});

describe("politeness, pain and wishes (0.4.0-dev.4, from DailyDialog)", () => {
  it("a bare apology is weak; sympathy asserts", () => {
    expect(decision("I’m sorry, sir. Let me transfer you.").kind).toBe("abstained");
    expect(decision("sorry to hear that")).toEqual({ kind: "expressed", primary: "sadness", secondary: [] });
    expect(decision("I’m so sorry for your loss")).toEqual({ kind: "expressed", primary: "sadness", secondary: [] });
  });
  it("“I’m afraid …” as a hedge isn't fear; “afraid of” is", () => {
    for (const t of ["I’m afraid that there is no room", "I’m afraid you can’t park here", "I’m afraid it’s sold out"]) expect(decision(t).kind).toBe("abstained");
    expect(decision("I’m afraid of heights")).toEqual({ kind: "expressed", primary: "fear", secondary: [] });
  });
  it("a wished-for feeling isn't felt yet", () => {
    for (const t of ["I just want to enjoy what I’m doing", "I hope you’re happy", "I wish I was excited"]) {
      expect(analyze(t).exclusions!.map((x) => x.reason)).toContain("hypothetical");
    }
  });
  it("physical pain isn't sadness; heartache is", () => {
    for (const t of ["my stomach hurts", "sitting too close hurts my eyes"]) expect(decision(t).kind).toBe("abstained");
    expect(decision("my heart hurts")).toEqual({ kind: "expressed", primary: "sadness", secondary: [] });
  });
  it("greeting and offer formulas aren't readings", () => {
    for (const t of ["Happy Valentine’s Day", "Sure, I’d be glad to", "A trip to the beach would be fun", "I hate to disappoint you"]) expect(decision(t).kind).toBe("abstained");
    expect(decision("I’m so happy to see you")).toEqual({ kind: "expressed", primary: "joy", secondary: [] });
  });
});
