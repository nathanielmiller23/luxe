# Experiment: Comic Chat faces

Luxe Chat started from Microsoft Comic Chat, which turned chat into comic panels and picked each
character's expression from an emotion wheel. This experiment brings back that wheel's faces:
Typelex's reading of a message picks one, and it shows in the message's sequence column, above
the number. Turn it on or off with **Comic faces** in the sidebar (on by default while the
experiment runs; stored in `luxe-chat:faces:v1`).

## The faces

They are Comic Chat's own emotion-wheel images (`docs/img/faces/*.png` in
[microsoft/comic-chat](https://github.com/microsoft/comic-chat), MIT License, art by Jim
Woodring), drawn at 20×26 pixels. `packages/ui/scripts/comic-faces.mjs` converts each to
SVG paths, one unit per pixel:
- the gray background becomes transparent;
- the line work keeps its anti-aliasing as six opacity steps;
- the face is filled with the palette's `text` color and the lines drawn in `canvas`, so it sits in
  the dark theme without a pure-white block.

Nothing is redrawn or smoothed. The stylesheet shows them at 1.5× (30×39), because 20×26 was hard
to read beside 16px text; on 2× screens each source pixel is a crisp 3×3 block.

Regenerate with `node packages/ui/scripts/comic-faces.mjs <path to a comic-chat clone>`
(`--check` verifies the committed file).

## Which face

| Reading | Face |
| --- | --- |
| No clear signal, withheld, mixed, "No signal" override | neutral |
| Joy | happy; laughing at intensity 0.65 or more ("I'm thrilled!!!") |
| Affection | coy |
| Sadness | sad |
| Anger | angry; shouting at intensity 0.65 or more ("I'm furious!!") |
| Surprise, fear | shouting (the wheel has no scared face) |
| An override | the plain face for the chosen emotion |
| Analysis off, or a message not sent yet | no face |

`faceFor` in `apps/chat/app/lib/typelex-view.ts` holds this mapping, with tests in
`faces.test.ts`.

## Fit

The face goes in the sequence column's empty gutter, beside the message text, so messages don't
get taller. At 760px and below, the text spans the full width, so the face moves into the header
row beside the number.

## Against the standards

This is an exception to `DESIGN_STANDARDS.md` and needs owner approval to ship (§12):
- **§1.2** prohibits faces and characters.
- **§9.1** says a reading must look like analysis, not a character's mood. The face shows the
  reading of the text, not the person, but it's easy to read it as the latter.

Mitigations:
- The face is decorative and hidden from assistive technology. The reading is always also in
  words under the message.
- It's a setting, so anyone can turn it off.
- The analysis panel is unchanged.
