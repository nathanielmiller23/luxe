import { useState, type SyntheticEvent } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ChatComposer } from "./ChatComposer";
import { MessageRecord } from "./MessageRecord";
import { Surface } from "./Surface";
import { TraceList } from "./TraceList";

const meta = {
  title: "Luxe/Conversation",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function ConversationComposition() {
  const [value, setValue] = useState("I really love the restraint in this direction.");
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => event.preventDefault();

  return (
    <div style={{ display: "grid", gap: 24, maxWidth: 800, margin: "0 auto" }}>
      <div>
        <MessageRecord
          author="Mika Sato"
          emotion="affection"
          handle="mika.01"
          sequence="07"
          text="The deployment window moved to 01:30. I am honestly relieved."
          time="23:48"
        />
        <MessageRecord
          author="Ren Ito"
          currentUser
          emotion="neutral"
          handle="ren.noir"
          sequence="08"
          text="Acknowledged. I will update the room summary before the handoff."
          time="23:49"
        />
      </div>
      <Surface style={{ padding: 24 }}>
        <TraceList items={[
          { label: "love", value: "+5.4 affection · intensifier", tone: "positive" },
          { label: ".", value: "+0.25 affection · punctuation", tone: "neutral" },
        ]} />
      </Surface>
      <ChatComposer
        emotionLabel="affection"
        onChange={(event) => setValue(event.target.value)}
        onSubmit={onSubmit}
        value={value}
      />
    </div>
  );
}

export const Conversation: Story = { render: () => <ConversationComposition /> };
