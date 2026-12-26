import { penConfig } from '@/config/pen';

/** One pen point: x, y (page pixels), pressure 0 to 1, time in ms since the page was opened. */
export type InkPoint = [number, number, number, number];
export type InkStroke = { pts: InkPoint[] };
export type InkDoc = {
  v: 1;
  width: number;
  height: number;
  lineHeight?: number;
  strokes: InkStroke[];
};

export type InkStatus = 'NONE' | 'PENDING' | 'DONE' | 'FAILED';
export type InkColumn = 'complaints' | 'diagnosis' | 'advice';
/** The word the API uses in the address for each block (Symptoms are `complaints` in the note). */
export const INK_URL_FIELD: Record<InkColumn, 'symptoms' | 'diagnosis' | 'advice'> = {
  complaints: 'symptoms',
  diagnosis: 'diagnosis',
  advice: 'advice',
};

/** What the API returns for the pen writing of one block. */
export type InkFieldView = {
  source: 'TYPED' | 'PEN';
  strokes: InkDoc | null;
  convertedText: string | null;
  status: InkStatus;
  updatedAt: string;
};
export type InkViewMap = Partial<Record<InkColumn, InkFieldView>>;

export const emptyDoc = (width: number): InkDoc => ({
  v: penConfig.docVersion,
  width,
  height: penConfig.startLines * penConfig.lineHeightPx,
  lineHeight: penConfig.lineHeightPx,
  strokes: [],
});

export const pointCount = (doc: InkDoc): number =>
  doc.strokes.reduce((n, s) => n + s.pts.length, 0);
export const hasWriting = (doc: InkDoc | null | undefined): boolean =>
  !!doc && doc.strokes.some((s) => s.pts.length > 0);

/** Only the pen writes. A mouse writes only when the hospital allows it; touch and a resting palm never do. */
export function mayWrite(pointerType: string, allowMouse: boolean): boolean {
  return pointerType === 'pen' || (allowMouse && pointerType === 'mouse');
}

/** The page grows when the pen comes within the last lines. Returns the new number of lines (or the same). */
export function linesFor(currentLines: number, penY: number): number {
  const { lineHeightPx, growWithinLines, growLines, maxLines } = penConfig;
  const penLine = penY / lineHeightPx;
  if (penLine >= currentLines - growWithinLines && currentLines < maxLines) {
    return Math.min(currentLines + growLines, maxLines);
  }
  return currentLines;
}

/** Thickness of the line at a point: the harder the pressure, the thicker (a mouse reports 0.5). */
export function widthAt(pressure: number): number {
  const p = Math.min(Math.max(pressure, 0), 1);
  return penConfig.penMinPx + (penConfig.penMaxPx - penConfig.penMinPx) * p;
}

/**
 * Smooths a stroke into an SVG path: straight to the first point, then a curve through the middle of each pair of
 * points (quadratic), so a shaky pen gives a clean line. One dot (a tap) becomes a very short line.
 */
export function strokePath(pts: readonly InkPoint[]): string {
  const first = pts[0];
  if (!first) {
    return '';
  }
  if (pts.length === 1) {
    return `M${first[0]} ${first[1]}l0.01 0`;
  }
  let d = `M${first[0]} ${first[1]}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const a = pts[i] as InkPoint;
    const b = pts[i + 1] as InkPoint;
    d += `Q${a[0]} ${a[1]} ${(a[0] + b[0]) / 2} ${(a[1] + b[1]) / 2}`;
  }
  const last = pts[pts.length - 1] as InkPoint;
  return `${d}L${last[0]} ${last[1]}`;
}

/** The height of one ruled line, with a floor so a malformed value cannot make millions of lines. */
export const inkLineHeight = (doc: InkDoc): number =>
  Math.max(doc.lineHeight ?? penConfig.lineHeightPx, penConfig.lineHeightPx / 4);

/** The part of the page that holds writing (to show a handwritten block at the size it needs). */
export function inkBounds(doc: InkDoc): { top: number; bottom: number } {
  const lineH = inkLineHeight(doc);
  const ys = doc.strokes.flatMap((s) => s.pts.map((p) => p[1]));
  if (ys.length === 0) {
    return { top: 0, bottom: lineH };
  }
  const lastLine = Math.floor(Math.max(...ys) / lineH) + 1;
  // twice what the writing page allows: nothing real is cut, a stray far-away point cannot hang the print page
  return { top: 0, bottom: Math.min(lastLine, penConfig.maxLines * 2) * lineH };
}

/** The written part of a page as pieces of `printChunkLines` lines, top to bottom with no gap (for printing). */
export function inkChunks(doc: InkDoc): Array<{ top: number; bottom: number }> {
  const step = inkLineHeight(doc) * penConfig.printChunkLines;
  const { bottom } = inkBounds(doc);
  return Array.from({ length: Math.ceil(bottom / step) }, (_, i) => ({
    top: i * step,
    bottom: Math.min((i + 1) * step, bottom),
  }));
}

/** Removes the last stroke (Undo). */
export const withoutLastStroke = (doc: InkDoc): InkDoc => ({
  ...doc,
  strokes: doc.strokes.slice(0, -1),
});

/** True when a block's converted text is on its way. */
export const isConverting = (view: InkFieldView | undefined): boolean => view?.status === 'PENDING';
