import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "./Badge";
import { BrandMark } from "./BrandMark";
import { Button } from "./Button";
import { EmotionMeter } from "./EmotionMeter";
import { PresenceSummary } from "./PresenceSummary";
import { RoomNavItem } from "./RoomNavItem";
import { ScoreMatrix } from "./ScoreMatrix";
import { SectionHeading } from "./SectionHeading";
import { Surface } from "./Surface";

const meta = {
  title: "Luxe/Foundation",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Gallery: Story = {
  render: () => (
    <div style={{ display: "grid", gap: 48, maxWidth: 960, margin: "0 auto" }}>
      <SectionHeading eyebrow="System / 01" title="Controlled communication" action={<Badge dot tone="success">Connected</Badge>} />
      <Surface variant="raised" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24, padding: 24 }}>
        <BrandMark />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <Button>Primary action</Button>
          <Button tone="quiet">Secondary action</Button>
          <Button tone="danger">Destructive action</Button>
        </div>
      </Surface>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 24 }}>
        <Surface style={{ display: "grid", gap: 8, padding: 16 }}>
          <RoomNavItem active code="01" count={8} label="Velvet Lobby" />
          <RoomNavItem code="02" count={3} label="Northbound" />
          <RoomNavItem code="03" label="Archive" locked />
        </Surface>
        <Surface style={{ display: "grid", gap: 24, padding: 24 }}>
          <PresenceSummary count={8} />
          <EmotionMeter confidence="high" emotion="affection" intensity={0.78} />
          <ScoreMatrix items={[
            { label: "affection", value: 5.4, active: true },
            { label: "joy", value: 1.2 },
            { label: "sadness", value: 0 },
          ]} />
        </Surface>
      </div>
    </div>
  ),
};
