import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { analyze, describeDecision, type EmotionResult } from "@luxe/typelex";
import { TypelexGlance } from "./TypelexGlance";
import { TypelexInspector } from "./TypelexInspector";

const meta = {
  title: "Luxe/Typelex analysis",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const SAMPLE_TEXT = "I really love the restraint in this direction.";
const SAMPLE_RESULT = analyze(SAMPLE_TEXT);

const NEUTRAL_TEXT = "The deployment window moved to 01:30.";
const NEUTRAL_RESULT = analyze(NEUTRAL_TEXT);

// "ﬁ" (U+FB01, a single ligature codepoint) normalizes to the two codepoints "fi" under NFKC,
// which is exactly the case that exposed the Iteration 1 offset bug (see analyze.test.ts
// "Unicode offset correctness"). Selecting "love" must still highlight the right span with a
// length-changing character earlier in the message. (Since 0.3.0 the cue needs a subject, so
// the ligature now sits in "ﬁnally" before "I love".)
const UNICODE_TEXT = "ﬁnally, I love the restraint in this direction.";
const UNICODE_RESULT = analyze(UNICODE_TEXT);

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="luxe-story-canvas">{children}</div>;
}

/** Tier 1 — the compact reading next to the composer, both collapsed and expanded. */
export const Glance: Story = {
  render: () => {
    function Composition() {
      const [expanded, setExpanded] = useState(false);
      return (
        <Shell>
          <div style={{ display: "grid", gap: 24, maxWidth: 640 }}>
            <TypelexGlance
              emotion={SAMPLE_RESULT.emotion}
              expanded={expanded}
              label={describeDecision(SAMPLE_RESULT.decision)}
              intensity={SAMPLE_RESULT.rendering.intensity}
              onToggleExpanded={() => setExpanded((open) => !open)}
              targetLabel="Draft"
            />
          </div>
        </Shell>
      );
    }
    return <Composition />;
  },
};

/** Tier 2 — the default Explanation view: plain language first, scores and trace disclosed. */
export const Explanation: Story = {
  render: () => (
    <Shell>
      <div style={{ maxWidth: 360 }}>
        <TypelexInspector
          fullTraceOpen={false}
          onSelectEvidence={() => {}}
          onToggleFullTrace={() => {}}
          onToggleScores={() => {}}
          result={SAMPLE_RESULT}
          scoresOpen={false}
          selectedEvidenceIndex={null}
          sourceText={SAMPLE_TEXT}
          targetLabel="Draft"
        />
      </div>
    </Shell>
  ),
};

/** Tier 2, interactive — selecting a trace entry highlights its source span (Addendum A.6). */
export const EvidenceSelected: Story = {
  render: () => {
    function Composition() {
      const [fullTraceOpen, setFullTraceOpen] = useState(true);
      const [selectedEvidenceIndex, setSelectedEvidenceIndex] = useState<number | null>(0);
      return (
        <Shell>
          <div style={{ maxWidth: 360 }}>
            <TypelexInspector
              fullTraceOpen={fullTraceOpen}
              onSelectEvidence={setSelectedEvidenceIndex}
              onToggleFullTrace={setFullTraceOpen}
              onToggleScores={() => {}}
              result={SAMPLE_RESULT}
              scoresOpen={false}
              selectedEvidenceIndex={selectedEvidenceIndex}
              sourceText={SAMPLE_TEXT}
              targetLabel="Draft"
            />
          </div>
        </Shell>
      );
    }
    return <Composition />;
  },
};

/**
 * Evidence selection on a Unicode-containing message (Iteration 1.1 regression coverage for the
 * fixed offset bug — see UNICODE_TEXT above). Selecting "love" must highlight exactly "love",
 * not a shifted span.
 */
export const EvidenceSelectedUnicode: Story = {
  render: () => {
    function Composition() {
      const [fullTraceOpen, setFullTraceOpen] = useState(true);
      const loveIndex = UNICODE_RESULT.evidence.findIndex((item) => item.token === "love");
      const [selectedEvidenceIndex, setSelectedEvidenceIndex] = useState<number | null>(loveIndex);
      return (
        <Shell>
          <div style={{ maxWidth: 360 }}>
            <TypelexInspector
              fullTraceOpen={fullTraceOpen}
              onSelectEvidence={setSelectedEvidenceIndex}
              onToggleFullTrace={setFullTraceOpen}
              onToggleScores={() => {}}
              result={UNICODE_RESULT}
              scoresOpen={false}
              selectedEvidenceIndex={selectedEvidenceIndex}
              sourceText={UNICODE_TEXT}
              targetLabel="Draft"
            />
          </div>
        </Shell>
      );
    }
    return <Composition />;
  },
};

/** Relative evidence scores disclosed — the secondary detail, not the default view. */
export const ScoresDisclosed: Story = {
  render: () => {
    function Composition() {
      const [scoresOpen, setScoresOpen] = useState(true);
      return (
        <Shell>
          <div style={{ maxWidth: 360 }}>
            <TypelexInspector
              fullTraceOpen={false}
              onSelectEvidence={() => {}}
              onToggleFullTrace={() => {}}
              onToggleScores={setScoresOpen}
              result={SAMPLE_RESULT}
              scoresOpen={scoresOpen}
              selectedEvidenceIndex={null}
              sourceText={SAMPLE_TEXT}
              targetLabel="Draft"
            />
          </div>
        </Shell>
      );
    }
    return <Composition />;
  },
};

/** Analyzing a past message instead of the draft — the explicit "back to draft" control. */
export const AnalyzingAMessage: Story = {
  render: () => (
    <Shell>
      <div style={{ maxWidth: 360 }}>
        <TypelexInspector
          fullTraceOpen={false}
          onResetToDraft={() => {}}
          onSelectEvidence={() => {}}
          onToggleFullTrace={() => {}}
          onToggleScores={() => {}}
          result={SAMPLE_RESULT}
          scoresOpen={false}
          selectedEvidenceIndex={null}
          sourceText={SAMPLE_TEXT}
          targetLabel="Message 02"
        />
      </div>
    </Shell>
  ),
};

/** Abstention — neutral result with no evidence. Looks intentional, not like an error. */
export const Abstention: Story = {
  render: () => (
    <Shell>
      <div style={{ maxWidth: 360 }}>
        <TypelexInspector
          fullTraceOpen={false}
          onSelectEvidence={() => {}}
          onToggleFullTrace={() => {}}
          onToggleScores={() => {}}
          result={NEUTRAL_RESULT}
          scoresOpen={false}
          selectedEvidenceIndex={null}
          sourceText={NEUTRAL_TEXT}
          targetLabel="Draft"
        />
      </div>
    </Shell>
  ),
};

/** Selects the first trace row matching `pick` and opens the full trace. */
function Selected({ text, result, pick }: { text: string; result: EmotionResult; pick: (rule: string, token: string) => boolean }) {
  const rows = [...result.evidence.map((e) => [e.rule, e.token] as const), ...(result.exclusions ?? []).map((x) => ["excluded", x.token] as const)];
  const initial = rows.findIndex(([rule, token]) => pick(rule, token));
  const [fullTraceOpen, setFullTraceOpen] = useState(true);
  const [selectedEvidenceIndex, setSelectedEvidenceIndex] = useState<number | null>(initial === -1 ? null : initial);
  return (
    <Shell>
      <div style={{ maxWidth: 360 }}>
        <TypelexInspector
          fullTraceOpen={fullTraceOpen}
          onSelectEvidence={setSelectedEvidenceIndex}
          onToggleFullTrace={setFullTraceOpen}
          onToggleScores={() => {}}
          result={result}
          scoresOpen={false}
          selectedEvidenceIndex={selectedEvidenceIndex}
          sourceText={text}
          targetLabel="Draft"
        />
      </div>
    </Shell>
  );
}

const NEGATED_TEXT = "I’m not sad.";
/** Slice 2 exit check: “not” suppresses “sad”. The reading is withheld, and selecting “not” marks both words. */
export const NegationSuppressed: Story = {
  render: () => <Selected pick={(rule) => rule === "negation"} result={analyze(NEGATED_TEXT)} text={NEGATED_TEXT} />,
};

const QUOTED_TEXT = "She said “I’m furious.”";
/** A quoted speaker’s cue is excluded with a reason. Selecting it marks the cue and the whole quotation. */
export const QuotedSpeaker: Story = {
  render: () => <Selected pick={(rule) => rule === "excluded"} result={analyze(QUOTED_TEXT)} text={QUOTED_TEXT} />,
};

const MIXED_TEXT = "I’m sad, but I’m happy for you.";
/** Two comparable self-reports: “Mixed cues · joy and sadness”, not a winner chosen by fixed order. */
export const MixedCues: Story = {
  render: () => <Selected pick={(rule) => rule === "contrast"} result={analyze(MIXED_TEXT)} text={MIXED_TEXT} />,
};
