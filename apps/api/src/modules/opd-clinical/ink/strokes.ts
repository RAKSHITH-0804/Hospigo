import { INK_CONFIG as C } from './ink.config';

/** One pen point: x, y (page pixels), pressure (0 to 1) and time (ms since the first point of the page). */
export type InkPoint = [number, number, number, number];
export type InkStroke = { pts: InkPoint[] };
/** What is stored: the strokes and the size of the writing page they were drawn on. */
export type InkDoc = {
  v: 1;
  width: number;
  height: number;
  /** Height of one ruled line of the writing page; lines are cut by it (else by the gaps between strokes). */
  lineHeight?: number;
  strokes: InkStroke[];
};

export type InkCheck =
  { ok: true; doc: InkDoc; points: number } | { ok: false; reason: 'INVALID' | 'TOO_LARGE' };

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Checks the strokes of one block and returns a clean copy (only the known fields). Nothing is trusted. */
export function checkInk(raw: unknown): InkCheck {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: 'INVALID' };
  }
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || !finite(r.width) || !finite(r.height) || !Array.isArray(r.strokes)) {
    return { ok: false, reason: 'INVALID' };
  }
  if (r.width <= 0 || r.height <= 0 || r.width > C.maxPageSize || r.height > C.maxPageSize) {
    return { ok: false, reason: 'INVALID' };
  }
  if (r.strokes.length > C.maxStrokes) {
    return { ok: false, reason: 'TOO_LARGE' };
  }
  let points = 0;
  const strokes: InkStroke[] = [];
  for (const s of r.strokes) {
    const pts = (s as { pts?: unknown } | null)?.pts;
    if (!Array.isArray(pts)) {
      return { ok: false, reason: 'INVALID' };
    }
    points += pts.length;
    if (points > C.maxPoints) {
      return { ok: false, reason: 'TOO_LARGE' };
    }
    const clean: InkPoint[] = [];
    for (const p of pts) {
      if (!Array.isArray(p) || p.length !== 4 || !p.every(finite)) {
        return { ok: false, reason: 'INVALID' };
      }
      const [x, y, pressure, time] = p as [number, number, number, number];
      clean.push([x, y, pressure, time]);
    }
    strokes.push({ pts: clean });
  }
  const doc: InkDoc = { v: 1, width: r.width, height: r.height, strokes };
  if (r.lineHeight !== undefined) {
    if (!finite(r.lineHeight) || r.lineHeight <= 0 || r.lineHeight > C.maxPageSize) {
      return { ok: false, reason: 'INVALID' };
    }
    doc.lineHeight = r.lineHeight;
  }
  if (Buffer.byteLength(JSON.stringify(doc), 'utf8') > C.maxBytes) {
    return { ok: false, reason: 'TOO_LARGE' };
  }
  return { ok: true, doc, points };
}

export const hasInk = (doc: InkDoc): boolean => doc.strokes.some((s) => s.pts.length > 0);

type Box = { top: number; bottom: number; strokes: InkStroke[] };

/**
 * Splits the strokes into lines of writing, top to bottom, each line left to right. A stroke joins the
 * current line while it overlaps it vertically; a clear gap starts a new line. The engines read one line at a time.
 */
export function splitLines(doc: InkDoc): InkStroke[][] {
  const withBox = doc.strokes
    .filter((s) => s.pts.length > 0)
    .map((s) => {
      const ys = s.pts.map((p) => p[1]);
      const xs = s.pts.map((p) => p[0]);
      return { s, top: Math.min(...ys), bottom: Math.max(...ys), left: Math.min(...xs) };
    })
    .sort((a, b) => (a.top + a.bottom) / 2 - (b.top + b.bottom) / 2);
  if (doc.lineHeight) {
    const rows = new Map<number, InkStroke[]>();
    for (const item of withBox) {
      const row = Math.floor((item.top + item.bottom) / 2 / doc.lineHeight);
      rows.set(row, [...(rows.get(row) ?? []), item.s]);
    }
    return [...rows.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, strokes]) =>
        strokes.sort(
          (a, b) => Math.min(...a.pts.map((p) => p[0])) - Math.min(...b.pts.map((p) => p[0])),
        ),
      );
  }
  const lines: Box[] = [];
  for (const item of withBox) {
    const last = lines[lines.length - 1];
    const height = last ? Math.max(last.bottom - last.top, 1) : 1;
    const centre = (item.top + item.bottom) / 2;
    if (last && centre < last.bottom + height * C.lineGapFactor && centre > last.top - height) {
      last.strokes.push(item.s);
      last.top = Math.min(last.top, item.top);
      last.bottom = Math.max(last.bottom, item.bottom);
    } else {
      lines.push({ top: item.top, bottom: item.bottom, strokes: [item.s] });
    }
  }
  return lines.map((l) =>
    l.strokes.sort(
      (a, b) => Math.min(...a.pts.map((p) => p[0])) - Math.min(...b.pts.map((p) => p[0])),
    ),
  );
}
