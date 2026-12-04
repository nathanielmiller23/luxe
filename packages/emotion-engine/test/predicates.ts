/**
 * Machine-checkable V1 acceptance predicates for the §2 baseline probes, written against the
 * legacy `EmotionResult` fields so they apply to both the foundation and later engines. Each
 * returns a list of violated conditions (empty means the predicate holds).
 */
import { EMOTIONS, type EmotionResult } from "../src/index";

type Check = (r: EmotionResult) => string[];

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

const builders: Record<string, (arg: string) => Check> = {
  "notEmotion": (e) => (r) => (r.emotion === e ? [`emotion is ${e}`] : []),
  "emotion": (e) => (r) => (r.emotion !== e ? [`emotion is ${r.emotion}, expected ${e}`] : []),
  "neitherEmotion": (list) => (r) =>
    list.split(",").filter((e) => r.emotion === e).map((e) => `emotion is ${e}`),
  "punctuationNotAttachedTo": (e) => (r) =>
    r.evidence.some((ev) => ev.rule === "punctuation" && ev.emotion === e)
      ? [`punctuation evidence attached to ${e} (crosses a clause boundary)`]
      : [],
  "retainsBothNotByEnumOrder": (list) => (r) => {
    const [first, second] = list.split(",") as [string, string];
    const out: string[] = [];
    for (const e of [first, second]) {
      if (!r.evidence.some((ev) => ev.emotion === e && ev.delta > 0)) out.push(`no positive evidence retained for ${e}`);
    }
    // The foundation breaks the 3–3 tie by its fixed enum order (sadness before joy). V1 may pick
    // joy via an explicit contrast trace, or abstain as mixed. It must not pick `first` by order.
    if (r.emotion === first) out.push(`${first} chosen over an equal-strength ${second} by fixed order`);
    return out;
  },
  "evidenceReconcilesToScores": () => (r) => {
    const out: string[] = [];
    for (const e of EMOTIONS) {
      const total = sum(r.evidence.filter((ev) => ev.emotion === e).map((ev) => ev.delta));
      if (Math.abs(total - (r.scores[e] ?? 0)) > 1e-9) out.push(`${e}: evidence sums to ${total}, score is ${r.scores[e]}`);
    }
    return out;
  },
  "sevenFiniteScores": () => (r) => {
    const out: string[] = [];
    const keys = Object.keys(r.scores);
    if (keys.length !== 7 || !EMOTIONS.every((e) => keys.includes(e))) out.push(`score keys are [${keys.join(",")}]`);
    for (const [k, v] of Object.entries(r.scores)) if (!Number.isFinite(v)) out.push(`score ${k} is not finite`);
    for (const ev of r.evidence) {
      if (!Number.isFinite(ev.delta)) out.push(`evidence delta for "${ev.token}" is not finite`);
      if (!(EMOTIONS as readonly unknown[]).includes(ev.emotion)) out.push(`evidence emotion for "${ev.token}" is ${String(ev.emotion)}`);
    }
    return out;
  },
};

export function predicate(spec: string): Check {
  const colon = spec.indexOf(":");
  const name = colon === -1 ? spec : spec.slice(0, colon);
  const arg = colon === -1 ? "" : spec.slice(colon + 1);
  const make = builders[name];
  if (!make) throw new Error(`unknown predicate ${name}`);
  return make(arg);
}
