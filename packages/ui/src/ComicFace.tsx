import { COMIC_FACE_INK_LEVELS, COMIC_FACE_SIZE, COMIC_FACES, type ComicFaceName } from "./comicFaces";

export interface ComicFaceProps {
  readonly face: ComicFaceName;
}

/**
 * One of Microsoft Comic Chat's emotion-wheel faces, pixel for pixel from its original 20×26
 * drawing (the stylesheet scales it to 1.5×): a light face with dark lines, in the palette's text
 * and canvas colors.
 * Decorative: the reading it stands for is always also given in words, so it's hidden from
 * assistive technology.
 */
export function ComicFace({ face }: ComicFaceProps) {
  const { ink, fill } = COMIC_FACES[face];
  return (
    <svg
      aria-hidden="true"
      className="luxe-comic-face"
      data-face={face}
      focusable="false"
      height={COMIC_FACE_SIZE.height}
      shapeRendering="crispEdges"
      viewBox={`0 0 ${COMIC_FACE_SIZE.width} ${COMIC_FACE_SIZE.height}`}
      width={COMIC_FACE_SIZE.width}
    >
      <path className="luxe-comic-face__fill" d={fill} />
      {ink.map((d, i) => (d ? <path className="luxe-comic-face__ink" d={d} fillOpacity={(i + 1) / COMIC_FACE_INK_LEVELS} key={i} /> : null))}
    </svg>
  );
}
