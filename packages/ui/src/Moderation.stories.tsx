import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ConfirmButton } from "./ConfirmButton";
import { MessageRecord } from "./MessageRecord";
import { ParticipantRecord } from "./ParticipantRecord";
import { RoomManagePanel, type ManageState } from "./RoomManagePanel";
import { RoomStatusNotice } from "./RoomStatusNotice";
import { Button } from "./Button";

/** Room owners and moderators (networked mode). */
const meta = {
  title: "Luxe/Moderation",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="luxe-story-canvas">{children}</div>;
}

const NOW = Date.UTC(2026, 11, 1, 22, 40);
const time = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const PEOPLE = [
  { clientId: "avery", displayName: "Avery", role: "owner" as const, self: true },
  { clientId: "casey", displayName: "Casey", role: "moderator" as const },
  { clientId: "blake", displayName: "Blake" },
  { clientId: "drew", displayName: "Drew" },
];
const STATE: ManageState = {
  locked: false,
  hasPassword: true,
  bans: [{ clientId: "eli", displayName: "Eli", at: NOW - 3_600_000 }],
  moderatorKeys: [{ keyId: "k1a2b3c4d5e6", label: "Casey", createdAt: NOW - 7_200_000 }],
  audit: [
    { at: NOW - 600_000, actorName: "Casey", actorRole: "moderator", action: "delete_message", target: "a message from Eli" },
    { at: NOW - 3_600_000, actorName: "Avery", actorRole: "owner", action: "ban", target: "Eli" },
    { at: NOW - 7_200_000, actorName: "Avery", actorRole: "owner", action: "create_moderator_key", target: "Casey" },
  ],
};
const noop = () => {};
const handlers = { onBan: noop, onChangePassword: noop, onClose: noop, onCreateModeratorKey: noop, onRemove: noop, onRevokeModeratorKey: noop, onSetLocked: noop, onUnban: noop };

/** The owner's view: people, bans, lock, password, moderator keys, owner key, and the log. */
export const ManageAsOwner: Story = {
  render: () => (
    <Shell>
      <RoomManagePanel {...handlers} formatTime={time} ownerKey={`o_${"Q".repeat(43)}`} participants={PEOPLE} role="owner" roomName="Board" state={STATE} />
    </Shell>
  ),
};

/** A moderator sees people, bans, and the log, but not the owner's controls or key list. */
export const ManageAsModerator: Story = {
  render: () => (
    <Shell>
      <RoomManagePanel
        {...handlers}
        formatTime={time}
        participants={PEOPLE.map((p) => ({ ...p, self: p.clientId === "casey" }))}
        result={{ ok: true, message: "Removed Blake." }}
        role="moderator"
        roomName="Board"
        state={{ ...STATE, moderatorKeys: undefined }}
      />
    </Shell>
  ),
};

/** Just after creating a moderator key: shown once, ready to copy. A refused action reads as an error. */
export const ManageResults: Story = {
  render: () => (
    <Shell>
      <RoomManagePanel {...handlers} formatTime={time} participants={PEOPLE} result={{ ok: true, message: "Moderator key created.", key: `m_${"Z".repeat(43)}` }} role="owner" roomName="Board" state={STATE} />
      <RoomManagePanel {...handlers} formatTime={time} participants={PEOPLE.slice(0, 1)} result={{ ok: false, message: "Only the room's owner can do that." }} role="owner" roomName="Board" state={{ ...STATE, locked: true, bans: [], audit: [], moderatorKeys: [] }} />
    </Shell>
  ),
};

/** Before the server has sent the management state. */
export const ManageLoading: Story = {
  render: () => (
    <Shell>
      <RoomManagePanel {...handlers} participants={PEOPLE.slice(0, 1)} role="moderator" roomName="Board" />
    </Shell>
  ),
};

export const Participants: Story = {
  render: () => (
    <Shell>
      <ul className="luxe-participant-list" style={{ maxWidth: 480 }}>
        <ParticipantRecord name="Avery" role="owner" self />
        <ParticipantRecord name="Casey" role="moderator" />
        <ParticipantRecord
          actions={
            <Button size="small" tone="quiet">
              Remove
            </Button>
          }
          name="Blake"
        />
      </ul>
    </Shell>
  ),
};

/** Destructive actions ask first. Click "Ban" to see the confirmation. */
export const Confirmation: Story = {
  render: () => {
    function Composition() {
      const [done, setDone] = useState(false);
      return (
        <Shell>
          <ConfirmButton confirmLabel="Ban Blake" label="Ban" onConfirm={() => setDone(true)} prompt="Ban Blake from this room?" />
          <p className="luxe-manage__note">{done ? "Confirmed." : "Not confirmed yet."}</p>
        </Shell>
      );
    }
    return <Composition />;
  },
};

/** What an owner or moderator sees on each message: a Remove control that asks first. */
export const MessageWithRemove: Story = {
  render: () => (
    <Shell>
      <div style={{ maxWidth: 640 }}>
        <MessageRecord author="Blake" emotion="neutral" handle="4f2a91c0" onDelete={noop} sequence="07" text="This message can be removed by a moderator." time="22:41" />
      </div>
    </Shell>
  ),
};

/** Why a room isn't shown: each says what happened and offers one next step. */
export const AccessNotices: Story = {
  render: () => (
    <Shell>
      <RoomStatusNotice action={<Button tone="quiet">Go to Velvet Lobby</Button>} kicker="Banned" message="A moderator banned you from Board. You can't join it again unless the ban is lifted." />
      <RoomStatusNotice action={<Button tone="quiet">Join with a key</Button>} kicker="Room locked" message="Board is locked. Only people who were already in it can come back. An owner or moderator key still works." />
      <RoomStatusNotice action={<Button tone="quiet">Join again</Button>} kicker="Removed" message="A moderator removed you from Board. You can join again." />
      <RoomStatusNotice action={<Button tone="quiet">Join without a key</Button>} kicker="Key not accepted" message="That owner or moderator key isn't right, or it was revoked. It wasn't saved." />
    </Shell>
  ),
};
