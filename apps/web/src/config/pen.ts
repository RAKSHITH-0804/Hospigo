/**
 * Pen writing (handwritten note blocks): the numbers in one place. Sizes of the writing page are in CSS pixels of
 * the page itself; the ruled lines are drawn by CSS from the same line height.
 */
export const penConfig = {
  /** Height of one ruled line (also sent with the strokes so the server can cut the page into lines). */
  lineHeightPx: 52,
  /** The page starts with this many lines and grows by `growLines` when the pen reaches the last `growWithinLines`. */
  startLines: 12,
  growLines: 6,
  growWithinLines: 2,
  maxLines: 200,
  /** Width of the page the strokes are stored against (the screen draws it scaled to fit). */
  pageWidthPx: 1000,
  /** Pen thickness at no pressure and at full pressure. */
  penMinPx: 1.5,
  penMaxPx: 3.5,
  /** A point closer than this to the last one is skipped (keeps the strokes small). */
  minPointDistancePx: 1.2,
  /** Finger scrolling on the writing page is done by hand (the surface keeps touch-action none for the pen). */
  fingerScrollFactor: 1,
  /** The converted text of a block is looked for again this often while it says Converting. */
  pollMs: 2500,
  /** Printing: long handwriting is cut into pieces of this many lines, so a page break falls between pieces. */
  printChunkLines: 8,
  /** The biggest body the web accepts for one block (the API limit of 2 MB plus room for the JSON around it). */
  maxBodyBytes: 2 * 1024 * 1024 + 64 * 1024,
  /** Marks a stroke point list as a version-1 document. */
  docVersion: 1,
} as const;
