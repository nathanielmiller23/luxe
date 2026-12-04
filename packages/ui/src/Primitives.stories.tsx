import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { AnalysisDisclosure } from "./AnalysisDisclosure";
import { AnalysisSummary } from "./AnalysisSummary";
import { AnalysisTarget } from "./AnalysisTarget";
import { Button } from "./Button";
import { DeveloperTrace } from "./DeveloperTrace";
import { Dialog } from "./Dialog";
import { Divider } from "./Divider";
import { EvidenceExcerpt } from "./EvidenceExcerpt";
import { EvidenceExplanation } from "./EvidenceExplanation";
import { IconButton } from "./IconButton";
import { Input } from "./Input";
import { Menu } from "./Menu";
import { MobileNavTrigger } from "./MobileNavDrawer";
import { Select } from "./Select";
import { Skeleton } from "./Skeleton";
import { Spinner } from "./Spinner";
import { StatusBanner } from "./StatusBanner";
import { Switch } from "./Switch";
import { Textarea } from "./Textarea";
import { Toast, ToastRegion } from "./Toast";
import { Tooltip } from "./Tooltip";

/**
 * The Iteration 1 primitives, each with the states that apply: default, hover and focus (real
 * CSS states: use the pointer or Tab), disabled, loading, empty, and error.
 */
const meta = {
  title: "Luxe/Primitives",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="luxe-story-canvas" style={{ display: "grid", gap: 32, alignContent: "start" }}>
      {children}
    </div>
  );
}
const Column = ({ children }: { children: React.ReactNode }) => <div style={{ display: "grid", gap: 16, maxWidth: 480 }}>{children}</div>;
const Row = ({ children }: { children: React.ReactNode }) => <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>{children}</div>;

const Close = () => (
  <svg fill="none" height="16" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 16 16" width="16">
    <path d="M3 3l10 10M13 3L3 13" />
  </svg>
);

export const Fields: Story = {
  render: () => (
    <Shell>
      <Column>
        <label className="luxe-field__label" htmlFor="bare-input">
          Bare input (labelled by the caller)
        </label>
        <Input id="bare-input" />
        <Input aria-label="Invalid bare input" defaultValue="not valid" invalid />
        <Input aria-label="Disabled bare input" defaultValue="Disabled" disabled />
        <Textarea hint="Optional." label="Notes" />
        <Textarea defaultValue="x" error="Use at least 8 characters." label="Notes with an error" />
        <Select label="Retention" options={[{ value: "1000", label: "Latest 1,000 messages" }, { value: "200", label: "Latest 200 messages" }, { value: "none", label: "Not available yet", disabled: true }]} />
        <Select error="Choose a retention." label="Retention with an error" options={[{ value: "", label: "Choose…" }]} />
        <Select disabled label="Disabled select" options={[{ value: "a", label: "Fixed" }]} />
      </Column>
    </Shell>
  ),
};

export const Switches: Story = {
  render: () => {
    function Composition() {
      const [on, setOn] = useState(true);
      const [off, setOff] = useState(false);
      return (
        <Shell>
          <Column>
            <Switch checked={on} label="Analysis" onChange={setOn} />
            <Switch checked={off} hint="Applies at once." label="Sounds" onChange={setOff} />
            <Switch checked disabled label="Disabled" onChange={() => {}} />
          </Column>
        </Shell>
      );
    }
    return <Composition />;
  },
};

/** Hover or Tab to an icon button to see its tooltip; Escape hides it. */
export const IconButtonsAndTooltips: Story = {
  render: () => (
    <Shell>
      <Row>
        <IconButton icon={<Close />} label="Close panel" />
        <IconButton icon={<Close />} label="Remove" tone="danger" />
        <IconButton disabled icon={<Close />} label="Unavailable" />
        <Tooltip placement="bottom" text="Opens the room list">
          <Button tone="quiet">With a tooltip below</Button>
        </Tooltip>
        <MobileNavTrigger onClick={() => {}} />
      </Row>
    </Shell>
  ),
};

export const Menus: Story = {
  render: () => {
    function Composition() {
      const [picked, setPicked] = useState("Nothing chosen.");
      return (
        <Shell>
          <Row>
            <Menu
              items={[
                { label: "Copy code", onSelect: () => setPicked("Copy code") },
                { label: "Lock room", onSelect: () => setPicked("Lock room") },
                { label: "Unavailable", onSelect: () => {}, disabled: true },
                { label: "Leave room", onSelect: () => setPicked("Leave room"), tone: "danger" },
              ]}
              label="Room actions"
            />
            <span className="luxe-manage__note">{picked}</span>
          </Row>
        </Shell>
      );
    }
    return <Composition />;
  },
};

export const Dialogs: Story = {
  render: () => {
    function Composition() {
      const [open, setOpen] = useState(false);
      return (
        <Shell>
          <Row>
            <Button onClick={() => setOpen(true)}>Open dialog</Button>
          </Row>
          <Dialog
            actions={
              <>
                <Button onClick={() => setOpen(false)} tone="danger">
                  Delete room
                </Button>
                <Button onClick={() => setOpen(false)} tone="quiet">
                  Cancel
                </Button>
              </>
            }
            description="Its messages are removed for everyone. This can't be undone."
            onClose={() => setOpen(false)}
            open={open}
            title="Delete Board?"
          />
        </Shell>
      );
    }
    return <Composition />;
  },
};

export const Loading: Story = {
  render: () => (
    <Shell>
      <Column>
        <Skeleton />
        <Skeleton label="Loading rooms…" lines={2} />
        <Spinner label="Loading rooms…" />
        <Button aria-busy disabled>
          Creating room…
        </Button>
      </Column>
    </Shell>
  ),
};

export const Banners: Story = {
  render: () => (
    <Shell>
      <Column>
        <StatusBanner>Synced.</StatusBanner>
        <StatusBanner tone="success">Room created.</StatusBanner>
        <StatusBanner tone="warning">Not connected. New messages send when the connection is back.</StatusBanner>
        <StatusBanner
          action={
            <Button size="small" tone="quiet">
              Try again
            </Button>
          }
          tone="danger"
        >
          Couldn't load the room list.
        </StatusBanner>
      </Column>
    </Shell>
  ),
};

/** Toasts stay until dismissed. Real use renders the region once, at the app root. */
export const Toasts: Story = {
  render: () => {
    function Composition() {
      const [items, setItems] = useState(["Code copied.", "Message removed."]);
      return (
        <Shell>
          <Row>
            <Button onClick={() => setItems((t) => [...t, "Saved."])}>Show a toast</Button>
          </Row>
          <ToastRegion>
            {items.map((text, i) => (
              <Toast
                action={
                  text === "Message removed." ? (
                    <Button size="small" tone="quiet">
                      Undo
                    </Button>
                  ) : undefined
                }
                key={`${text}-${i}`}
                onDismiss={() => setItems((t) => t.filter((_, j) => j !== i))}
                tone={text === "Message removed." ? "success" : "info"}
              >
                {text}
              </Toast>
            ))}
          </ToastRegion>
        </Shell>
      );
    }
    return <Composition />;
  },
};

export const Dividers: Story = {
  render: () => (
    <Shell>
      <Column>
        <span>Above</span>
        <Divider />
        <span>Between content</span>
        <Divider tone="strong" />
        <span>Between controls</span>
      </Column>
    </Shell>
  ),
};

export const DeveloperTraces: Story = {
  render: () => (
    <Shell>
      <Column>
        <DeveloperTrace durationMs={0.42} engineVersion="0.4.0-dev.2" pack="en · sha256:44b8910a" policy="v1/1" ruleIds={["en.joy.happy", "en.mod.so"]} />
        <DeveloperTrace engineVersion="0.4.0-dev.2" />
      </Column>
    </Shell>
  ),
};

/** The parts the analysis panel is built from, on their own. */
export const AnalysisParts: Story = {
  render: () => {
    function Composition() {
      const [open, setOpen] = useState(false);
      const text = "I’m not sad, but I’m so happy for you!";
      return (
        <Shell>
          <Column>
            <AnalysisTarget label="Message 02" />
            <EvidenceExplanation text="“happy” is a joy cue (+2.00 joy)." />
            <EvidenceExcerpt highlights={[{ start: 25, end: 30, role: "selected" }]} sourceText={text} />
            <EvidenceExcerpt highlights={[]} sourceText="" />
            <AnalysisSummary summary="Joy, strong evidence." />
            <AnalysisDisclosure label="Relative evidence scores" onToggle={setOpen} open={open}>
              <p className="luxe-manage__note">Disclosed content.</p>
            </AnalysisDisclosure>
          </Column>
        </Shell>
      );
    }
    return <Composition />;
  },
};
