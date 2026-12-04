import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { CreateRoomForm } from "./CreateRoomForm";
import { DisplayNameForm } from "./DisplayNameForm";
import { JoinRoomForm } from "./JoinRoomForm";
import { PresenceSummary } from "./PresenceSummary";
import { TextField } from "./TextField";
import { ThemeSelector, type LuxeTheme } from "./ThemeSelector";
import { TypingIndicator } from "./TypingIndicator";

/** Rooms, passwords, presence, and typing (networked mode). */
const meta = {
  title: "Luxe/Rooms and presence",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="luxe-story-canvas">{children}</div>;
}

/** Create a room. Choose "Private" to see the password fields; submit empty to see validation. */
export const CreateRoom: Story = {
  render: () => (
    <Shell>
      <CreateRoomForm onCancel={() => {}} onSubmit={() => {}} />
    </Shell>
  ),
};

export const CreateRoomPending: Story = {
  render: () => (
    <Shell>
      <CreateRoomForm onCancel={() => {}} onSubmit={() => {}} pending />
    </Shell>
  ),
};

export const CreateRoomServerError: Story = {
  render: () => (
    <Shell>
      <CreateRoomForm error="You've created several rooms recently. Try again in a few minutes." onCancel={() => {}} onSubmit={() => {}} />
    </Shell>
  ),
};

export const JoinByCode: Story = {
  render: () => (
    <Shell>
      <JoinRoomForm mode="code" onCancel={() => {}} onSubmit={() => {}} />
    </Shell>
  ),
};

export const JoinByCodeNotFound: Story = {
  render: () => (
    <Shell>
      <JoinRoomForm error="No room has that code. Check it with the person who shared it." mode="code" onCancel={() => {}} onSubmit={() => {}} />
    </Shell>
  ),
};

export const PasswordRequired: Story = {
  render: () => (
    <Shell>
      <JoinRoomForm mode="password" onCancel={() => {}} onSubmit={() => {}} roomName="Board" />
    </Shell>
  ),
};

export const PasswordRejected: Story = {
  render: () => (
    <Shell>
      <JoinRoomForm error="That password isn't right." mode="password" onCancel={() => {}} onSubmit={() => {}} roomName="Board" />
    </Shell>
  ),
};

export const PasswordLockedOut: Story = {
  render: () => (
    <Shell>
      <JoinRoomForm error="Too many wrong passwords. Try again in a few minutes." mode="password" onCancel={() => {}} onSubmit={() => {}} pending roomName="Board" />
    </Shell>
  ),
};

/** The typing row in each state. It keeps its height when nobody is typing. */
export const Typing: Story = {
  render: () => (
    <Shell>
      <div style={{ display: "grid", gap: 16, maxWidth: 480 }}>
        <TypingIndicator names={[]} />
        <TypingIndicator names={["Mika Sato"]} />
        <TypingIndicator names={["Mika Sato", "Aoi Mercer"]} />
        <TypingIndicator names={["Mika Sato", "Aoi Mercer", "Guest 4F2A", "Ren"]} />
      </div>
    </Shell>
  ),
};

export const Presence: Story = {
  render: () => (
    <Shell>
      <div style={{ display: "grid", gap: 16 }}>
        <PresenceSummary count={8} label="demo participants" />
        <PresenceSummary count={2} label="here" names={["Ren Ito", "Mika Sato"]} />
        <PresenceSummary count={5} label="here" names={["Ren Ito", "Mika Sato", "Aoi Mercer", "Guest 4F2A", "Cy"]} />
      </div>
    </Shell>
  ),
};

export const DisplayName: Story = {
  render: () => {
    function Composition() {
      const [name, setName] = useState("Guest 4F2A");
      return (
        <Shell>
          <div style={{ maxWidth: 240 }}>
            <DisplayNameForm onSave={setName} value={name} />
          </div>
        </Shell>
      );
    }
    return <Composition />;
  },
};

export const TextFields: Story = {
  render: () => (
    <Shell>
      <div style={{ display: "grid", gap: 16, maxWidth: 360 }}>
        <TextField label="Room name" />
        <TextField hint="Optional. Shown under the room name." label="Description" />
        <TextField defaultValue="short" error="Use at least 8 characters." label="Password" type="password" />
        <TextField disabled label="Disabled" value="Not editable" />
      </div>
    </Shell>
  ),
};

/** The theme choice. Selecting here only changes this story's state; use the toolbar to restyle. */
export const Theme: Story = {
  render: () => {
    function Composition() {
      const [theme, setTheme] = useState<LuxeTheme>("classic");
      return (
        <Shell>
          <div style={{ maxWidth: 240 }}>
            <ThemeSelector onChange={setTheme} value={theme} />
          </div>
        </Shell>
      );
    }
    return <Composition />;
  },
};
