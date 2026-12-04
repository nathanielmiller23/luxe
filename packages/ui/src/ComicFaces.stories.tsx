import type { Meta, StoryObj } from "@storybook/react-vite";
import { ComicFace } from "./ComicFace";
import type { ComicFaceName } from "./comicFaces";
import { MessageRecord } from "./MessageRecord";

/** Experiment: Microsoft Comic Chat's emotion-wheel faces chosen by the Typelex reading. */
const meta = {
  title: "Luxe/Experiment: Comic faces",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const FACES: readonly { face: ComicFaceName; label: string }[] = [
  { face: "neu", label: "No clear signal" },
  { face: "hap", label: "Joy" },
  { face: "laf", label: "Joy (strong)" },
  { face: "coy", label: "Affection" },
  { face: "sad", label: "Sadness" },
  { face: "ang", label: "Anger" },
  { face: "sho", label: "Surprise, fear, strong anger" },
];

export const Faces: Story = {
  render: () => (
    <div className="luxe-story-canvas" style={{ display: "grid", gap: 24 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
        {FACES.map(({ face, label }) => (
          <figure key={face} style={{ display: "grid", justifyItems: "center", gap: 8, margin: 0, width: 96 }}>
            <ComicFace face={face} />
            <figcaption style={{ fontSize: 12, textAlign: "center" }}>{label}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  ),
};

const TRANSCRIPT: readonly { face: ComicFaceName; author: string; text: string; label: string; currentUser?: boolean }[] = [
  { face: "hap", author: "Mika Sato", text: "The deployment window moved to 01:30. I am honestly relieved.", label: "Joy" },
  { face: "neu", author: "Aoi Mercer", text: "I am not happy about the access change.", label: "Withheld · negated" },
  { face: "laf", author: "Ren Ito", text: "Yes! It finally passes 🎉", label: "Joy", currentUser: true },
  { face: "sad", author: "Mika Sato", text: "I'm sad we missed the window.", label: "Sadness" },
  { face: "ang", author: "Aoi Mercer", text: "I'm so annoyed with this build.", label: "Anger" },
];

function Transcript() {
  return (
    <div style={{ maxWidth: 760 }}>
      {TRANSCRIPT.map((m, i) => (
        <MessageRecord
          author={m.author}
          currentUser={m.currentUser}
          emotion="neutral"
          face={m.face}
          handle={m.author.split(" ")[0]!.toLowerCase()}
          key={i}
          label={m.label}
          sequence={String(i + 1).padStart(2, "0")}
          text={m.text}
          time={`23:4${i}`}
        />
      ))}
    </div>
  );
}

export const InTranscript: Story = {
  render: () => (
    <div className="luxe-story-canvas">
      <Transcript />
    </div>
  ),
};
