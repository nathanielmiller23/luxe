import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { analyzeCompact, describeDecision, SIGNALS } from "@luxe/typelex";
import { ChatComposer, type ComposerAnalysisState } from "./ChatComposer";
import { MessageRecord } from "./MessageRecord";
import { TypelexGlance } from "./TypelexGlance";
import { TypelexOverride } from "./TypelexOverride";

/**
 * Slice 4 reader controls (directive R5): the local off switch, the IME pause, and a
 * reversible per-message override. Readings come from the engine; the stories only hold state.
 */
const meta = {
  title: "Luxe/Typelex controls",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="luxe-story-canvas">{children}</div>;
}

const DRAFT = "I really love the restraint in this direction.";
const DRAFT_READING = analyzeCompact(DRAFT);
const MESSAGE = "I am not happy about the access change.";
const MESSAGE_READING = analyzeCompact(MESSAGE);
const OPTIONS = [...SIGNALS.map((s) => ({ value: s, label: describeDecision({ kind: "expressed", primary: s, secondary: [] }) })), { value: "none", label: "No signal" }];

/** The Glance with its on/off control. Off says so in words and offers only "Turn analysis on". */
export const AnalysisSwitch: Story = {
  render: () => {
    function Composition() {
      const [enabled, setEnabled] = useState(true);
      const [expanded, setExpanded] = useState(false);
      return (
        <Shell>
          <div style={{ display: "grid", gap: 24, maxWidth: 640 }}>
            <TypelexGlance
              analysisEnabled={enabled}
              emotion={DRAFT_READING.emotion}
              expanded={expanded}
              intensity={DRAFT_READING.intensity}
              label={describeDecision(DRAFT_READING.decision)}
              onToggleAnalysis={() => setEnabled((on) => !on)}
              onToggleExpanded={() => setExpanded((open) => !open)}
              targetLabel="Draft"
            />
            <ChatComposer
              analysisState={enabled ? "live" : "off"}
              emotionLabel={describeDecision(DRAFT_READING.decision)}
              onChange={() => {}}
              onSubmit={(e) => e.preventDefault()}
              value={DRAFT}
            />
          </div>
        </Shell>
      );
    }
    return <Composition />;
  },
};

/** The composer's signal status in each state: live, paused during IME composition, and off. */
export const ComposerAnalysisStates: Story = {
  render: () => (
    <Shell>
      <div style={{ display: "grid", gap: 24, maxWidth: 480 }}>
        {(["live", "paused", "off"] as ComposerAnalysisState[]).map((state) => (
          <ChatComposer
            analysisState={state}
            emotionLabel={describeDecision(DRAFT_READING.decision)}
            key={state}
            onChange={() => {}}
            onSubmit={(e) => e.preventDefault()}
            value={state === "paused" ? "今日はとても" : DRAFT}
          />
        ))}
      </div>
    </Shell>
  ),
};

/**
 * A reader overrides one message. The message shows "· your override" in words, and the
 * panel keeps naming the original Typelex reading. "Remove override" restores it.
 */
export const MessageOverride: Story = {
  render: () => {
    function Composition() {
      const [value, setValue] = useState<string | null>("joy");
      const chosen = OPTIONS.find((o) => o.value === value);
      return (
        <Shell>
          <div style={{ display: "grid", gap: 24, maxWidth: 560 }}>
            <MessageRecord
              author="Aoi Mercer"
              emotion={chosen ? (chosen.value === "none" ? "neutral" : (chosen.value as (typeof SIGNALS)[number])) : MESSAGE_READING.emotion}
              handle="aoi.signal"
              inspected
              label={chosen ? `${chosen.label} · your override` : describeDecision(MESSAGE_READING.decision)}
              onInspect={() => {}}
              sequence="02"
              text={MESSAGE}
              time="23:49"
            />
            <TypelexOverride
              onChange={setValue}
              options={OPTIONS}
              originalLabel={describeDecision(MESSAGE_READING.decision)}
              targetLabel="Message 02"
              value={value}
            />
          </div>
        </Shell>
      );
    }
    return <Composition />;
  },
};

/** No override: the select offers "Keep the Typelex reading" and explains that nothing is sent. */
export const MessageNoOverride: Story = {
  render: () => {
    function Composition() {
      const [value, setValue] = useState<string | null>(null);
      return (
        <Shell>
          <div style={{ maxWidth: 360 }}>
            <TypelexOverride onChange={setValue} options={OPTIONS} originalLabel={describeDecision(MESSAGE_READING.decision)} targetLabel="Message 02" value={value} />
          </div>
        </Shell>
      );
    }
    return <Composition />;
  },
};

/** With analysis off, messages say so and offer no inspect control. */
export const MessagesWithAnalysisOff: Story = {
  render: () => (
    <Shell>
      <div style={{ maxWidth: 560 }}>
        <MessageRecord author="Aoi Mercer" emotion="neutral" handle="aoi.signal" label="Analysis off" sequence="02" text={MESSAGE} time="23:49" />
      </div>
    </Shell>
  ),
};
