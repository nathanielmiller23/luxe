/**
 * Per-token normalization. It runs only after a token's original range has been captured, so it
 * can never shift an offset.
 *
 * NFKC folds ligatures, fullwidth forms, and compatibility characters. Lowercasing uses a fixed
 * locale. The supported apostrophes (U+2019 RIGHT SINGLE QUOTATION MARK and U+02BC MODIFIER
 * LETTER APOSTROPHE) become ASCII "'", so "I’m", "Iʼm", and "I'm" all match the same entry.
 *
 * There's deliberately no stemming or suffix stripping: that would turn "class" or a nickname
 * into an affect cue (directive §5.1.2).
 */
export function normalizeToken(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("en-US").replace(/[\u2019\u02BC]/g, "'");
}
