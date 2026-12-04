import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { ChatComposer } from "./ChatComposer";
import { ConnectionBanner } from "./ConnectionBanner";
import { EmptyRoom } from "./EmptyRoom";
import { MessageRecord } from "./MessageRecord";
import { MobileNavDrawer } from "./MobileNavDrawer";
import { RoomNavItem } from "./RoomNavItem";

const meta = {
  title: "Luxe/States",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="luxe-story-canvas" style={{ display: "grid", gap: 32 }}>{children}</div>;
}

/** Button: rest, disabled. Hover/focus-visible are real CSS states — use keyboard Tab or a
 * pointer against this story to see them; they are not separately screenshottable states. */
export const ButtonStates: Story = {
  render: () => (
    <Shell>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Button>Primary — rest</Button>
        <Button disabled>Primary — disabled</Button>
        <Button tone="quiet">Quiet — rest</Button>
        <Button disabled tone="quiet">Quiet — disabled</Button>
        <Button tone="danger">Danger — rest</Button>
      </div>
    </Shell>
  ),
};

export const RoomNavItemStates: Story = {
  render: () => (
    <Shell>
      <div style={{ display: "grid", gap: 8, maxWidth: 280 }}>
        <RoomNavItem code="01" count={8} label="Rest" />
        <RoomNavItem active code="02" count={3} label="Active / selected" />
        <RoomNavItem code="03" label="Restricted" locked />
      </div>
    </Shell>
  ),
};

/** Composer character-limit states: normal, near limit, at limit — color is always paired with
 * the number itself, per DESIGN_STANDARDS.md §2.4. */
export const ComposerLimitStates: Story = {
  render: () => {
    function Composition() {
      const [normal, setNormal] = useState("Within the normal range.");
      const [near, setNear] = useState("x".repeat(460));
      const [atLimit, setAtLimit] = useState("x".repeat(500));
      return (
        <Shell>
          <div style={{ display: "grid", gap: 24, maxWidth: 480 }}>
            <ChatComposer onChange={(e) => setNormal(e.target.value)} onSubmit={(e) => e.preventDefault()} value={normal} />
            <ChatComposer onChange={(e) => setNear(e.target.value)} onSubmit={(e) => e.preventDefault()} value={near} />
            <ChatComposer onChange={(e) => setAtLimit(e.target.value)} onSubmit={(e) => e.preventDefault()} value={atLimit} />
          </div>
        </Shell>
      );
    }
    return <Composition />;
  },
};

export const ComposerDisabled: Story = {
  render: () => (
    <Shell>
      <div style={{ maxWidth: 480 }}>
        <ChatComposer disabled onChange={() => {}} onSubmit={(e) => e.preventDefault()} value="" />
      </div>
    </Shell>
  ),
};

/** Message record selection state — explicit "Analyze this message" control. */
export const MessageRecordInspected: Story = {
  render: () => {
    function Composition() {
      const [inspected, setInspected] = useState(false);
      return (
        <Shell>
          <div style={{ maxWidth: 560 }}>
            <MessageRecord
              author="Mika Sato"
              emotion="affection"
              handle="mika.01"
              inspected={inspected}
              onInspect={() => setInspected((value) => !value)}
              sequence="07"
              text="The deployment window moved to 01:30. I am honestly relieved."
              time="23:48"
            />
          </div>
        </Shell>
      );
    }
    return <Composition />;
  },
};

/**
 * Delivery states: this browser's messages the room hasn't shown yet. "Waiting" while
 * disconnected (the outbox), "Sending" while connected. Each is replaced by the delivered
 * message, with its room position and reading, once it arrives.
 */
export const MessageRecordDelivery: Story = {
  render: () => (
    <Shell>
      <div style={{ maxWidth: 560 }}>
        <MessageRecord author="Ren Ito" currentUser emotion="neutral" handle="ren.noir" sequence="08" text="Delivered: the room shows it." time="23:49" />
        <MessageRecord author="Ren Ito" currentUser delivery="sending" emotion="neutral" handle="ren.noir" sequence="—" text="On its way to the room." time="23:50" />
        <MessageRecord author="Ren Ito" currentUser delivery="waiting" emotion="neutral" handle="ren.noir" sequence="—" text="Written while disconnected." time="23:51" />
      </div>
    </Shell>
  ),
};

export const EmptyRoomState: Story = {
  render: () => (
    <Shell>
      <EmptyRoom roomLabel="Northbound" />
    </Shell>
  ),
};

export const RestrictedRoomState: Story = {
  render: () => (
    <Shell>
      <EmptyRoom restricted roomLabel="Archive" />
    </Shell>
  ),
};

/**
 * Connection states (see ConnectionBanner.tsx). Shown in the live app only when the WebSocket
 * transport is active.
 */
export const ConnectionStatesPreview: Story = {
  render: () => (
    <Shell>
      <div style={{ display: "grid", gap: 16, maxWidth: 480 }}>
        <ConnectionBanner state="disconnected" />
        <ConnectionBanner state="reconnecting" />
      </div>
    </Shell>
  ),
};

/**
 * The top bar's connection status: plain text and a dot, no pill. `live` marks a status that
 * holds right now: in Luxe Classic its dot pulses every two seconds (DESIGN_STANDARDS §7.6).
 * Luxe Quiet and reduced motion show it still. The other states never pulse. The last one is
 * the same status as a pill, for comparison.
 */
export const ConnectionBadgeStates: Story = {
  render: () => (
    <Shell>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
        <Badge dot live plain tone="success">
          Connected
        </Badge>
        <Badge dot plain tone="warning">
          Connecting…
        </Badge>
        <Badge dot plain tone="warning">
          Reconnecting…
        </Badge>
        <Badge dot plain tone="warning">
          Not connected
        </Badge>
        <Badge dot live tone="success">
          Connected
        </Badge>
      </div>
    </Shell>
  ),
};

export const MobileNavDrawerOpen: Story = {
  render: () => {
    function Composition() {
      const [open, setOpen] = useState(true);
      return (
        <Shell>
          <Button onClick={() => setOpen(true)}>Open channel drawer</Button>
          <MobileNavDrawer label="Channel navigation" onClose={() => setOpen(false)} open={open}>
            <div style={{ display: "grid", gap: 16 }}>
              <span className="luxe-kicker">Rooms</span>
              <RoomNavItem active code="01" count={8} label="Velvet Lobby" />
              <RoomNavItem code="02" count={3} label="Northbound" />
            </div>
          </MobileNavDrawer>
        </Shell>
      );
    }
    return <Composition />;
  },
};
