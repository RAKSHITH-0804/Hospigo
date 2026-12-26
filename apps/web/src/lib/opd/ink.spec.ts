import { penConfig } from '@/config/pen';
import {
  emptyDoc,
  hasWriting,
  inkBounds,
  linesFor,
  mayWrite,
  pointCount,
  strokePath,
  widthAt,
  withoutLastStroke,
  type InkDoc,
  inkChunks,
} from './ink';

const doc = (ys: number[]): InkDoc => ({
  ...emptyDoc(1000),
  strokes: ys.map((y) => ({
    pts: [
      [10, y, 0.5, 0],
      [60, y + 4, 0.5, 5],
    ],
  })),
});

describe('only the pen writes', () => {
  it('a pen always writes; touch and a resting palm never do; a mouse only when the hospital allows it', () => {
    expect(mayWrite('pen', false)).toBe(true);
    expect(mayWrite('pen', true)).toBe(true);
    expect(mayWrite('touch', false)).toBe(false);
    expect(mayWrite('touch', true)).toBe(false);
    expect(mayWrite('mouse', false)).toBe(false);
    expect(mayWrite('mouse', true)).toBe(true);
    expect(mayWrite('', true)).toBe(false);
  });
});

describe('strokes', () => {
  it('counts points and knows an empty page', () => {
    expect(pointCount(doc([10, 70]))).toBe(4);
    expect(hasWriting(doc([]))).toBe(false);
    expect(hasWriting(null)).toBe(false);
    expect(hasWriting(doc([10]))).toBe(true);
  });

  it('undo takes off the last stroke only', () => {
    const d = doc([10, 70, 130]);
    expect(withoutLastStroke(d).strokes).toHaveLength(2);
    expect(withoutLastStroke(emptyDoc(1000)).strokes).toHaveLength(0);
  });

  it('smooths a stroke into a curve through the middle of each pair of points', () => {
    expect(strokePath([])).toBe('');
    expect(strokePath([[5, 6, 1, 0]])).toContain('M5 6');
    const path = strokePath([
      [0, 0, 1, 0],
      [10, 10, 1, 1],
      [20, 0, 1, 2],
    ]);
    expect(path).toBe('M0 0Q10 10 15 5L20 0');
  });

  it('the line is thicker with more pressure and never outside the pen limits', () => {
    expect(widthAt(0)).toBe(penConfig.penMinPx);
    expect(widthAt(1)).toBe(penConfig.penMaxPx);
    expect(widthAt(5)).toBe(penConfig.penMaxPx);
    expect(widthAt(-1)).toBe(penConfig.penMinPx);
    expect(widthAt(0.5)).toBeGreaterThan(widthAt(0.2));
  });

  it('a block is shown as tall as the lines that hold writing', () => {
    expect(inkBounds(emptyDoc(1000)).bottom).toBe(penConfig.lineHeightPx);
    expect(inkBounds(doc([10])).bottom).toBe(penConfig.lineHeightPx);
    expect(inkBounds(doc([10, penConfig.lineHeightPx * 2 + 4])).bottom).toBe(
      penConfig.lineHeightPx * 3,
    );
  });
});

describe('the page grows as the doctor writes', () => {
  it('adds lines when the pen comes near the last ones, and stops at the limit', () => {
    const h = penConfig.lineHeightPx;
    expect(linesFor(12, h * 3)).toBe(12);
    expect(linesFor(12, h * 10.5)).toBe(12 + penConfig.growLines);
    expect(linesFor(12, h * 11.5)).toBe(12 + penConfig.growLines);
    expect(linesFor(penConfig.maxLines, h * (penConfig.maxLines - 1))).toBe(penConfig.maxLines);
    expect(linesFor(penConfig.maxLines - 2, h * (penConfig.maxLines - 2))).toBe(penConfig.maxLines);
  });
});

describe('long writing is never cut off', () => {
  const h = penConfig.lineHeightPx;

  it('is shown down to its last line, far past 24 lines', () => {
    expect(inkBounds(doc([10, h * 39 + 4])).bottom).toBe(h * 40);
    expect(inkBounds(doc([h * 199 + 4])).bottom).toBe(h * 200);
  });
});

describe('inkBounds with a malformed stroke', () => {
  const stroke = (y: number) => ({ pts: [[10, y]] });

  it('stays bounded for a far-away point or a tiny line height', () => {
    const max = penConfig.maxLines * 2;
    const far = { version: 1, width: 1000, height: 600, strokes: [stroke(1e9)] } as never;
    expect(inkBounds(far).bottom).toBe(max * penConfig.lineHeightPx);
    const tiny = {
      version: 1,
      width: 1000,
      height: 600,
      lineHeight: 0.001,
      strokes: [stroke(1e9)],
    };
    expect(inkChunks(tiny as never).length).toBeLessThanOrEqual(max / penConfig.printChunkLines);
  });
});
