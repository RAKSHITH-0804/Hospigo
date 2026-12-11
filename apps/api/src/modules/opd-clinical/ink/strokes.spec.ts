import { INK_CONFIG } from './ink.config';
import { checkInk, hasInk, splitLines, type InkDoc } from './strokes';
import { renderLineGrey, greyToTensorData } from './engine/render-line';
import { FakeHandwritingEngine } from './engine/fake-engine';
import { UnavailableEngine } from './engine/unavailable-engine';
import { HandwritingEngineError } from './engine/handwriting-engine';

const doc = (strokes: InkDoc['strokes'], extra: Partial<InkDoc> = {}): InkDoc => ({
  v: 1,
  width: 800,
  height: 600,
  strokes,
  ...extra,
});
const line = (y: number, x0 = 10): InkDoc['strokes'][number] => ({
  pts: [
    [x0, y, 0.5, 0],
    [x0 + 30, y + 8, 0.5, 5],
  ],
});

describe('checkInk', () => {
  it('accepts a clean page and returns a copy with only the known fields', () => {
    const raw = { ...doc([line(20)]), lineHeight: 52, evil: 'x' };
    const out = checkInk(raw);
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(Object.keys(out.doc).sort()).toEqual([
        'height',
        'lineHeight',
        'strokes',
        'v',
        'width',
      ]);
      expect(out.points).toBe(2);
    }
  });

  it.each([
    ['not an object', 'abc'],
    ['an array', []],
    ['wrong version', { ...doc([]), v: 2 }],
    ['no strokes', { v: 1, width: 1, height: 1 }],
    ['a point with 3 numbers', doc([{ pts: [[1, 2, 3]] as never }])],
    ['a point with text', doc([{ pts: [[1, 2, 3, 'x']] as never }])],
    ['not finite', doc([{ pts: [[1, 2, 3, Infinity]] }])],
    ['zero size', { ...doc([]), width: 0 }],
    ['page too big', { ...doc([]), height: INK_CONFIG.maxPageSize + 1 }],
    ['bad line height', { ...doc([]), lineHeight: -4 }],
  ])('refuses %s as INVALID', (_name, raw) => {
    expect(checkInk(raw)).toEqual({ ok: false, reason: 'INVALID' });
  });

  it('refuses more than 50,000 points per block as TOO_LARGE', () => {
    const pts = Array.from(
      { length: INK_CONFIG.maxPoints + 1 },
      (_, i) => [i, i, 0.5, i] as [number, number, number, number],
    );
    expect(checkInk(doc([{ pts }]))).toEqual({ ok: false, reason: 'TOO_LARGE' });
    const exact = pts.slice(0, INK_CONFIG.maxPoints);
    expect(checkInk(doc([{ pts: exact }])).ok).toBe(true);
  });

  it('refuses more than 2 MB of JSON as TOO_LARGE', () => {
    // 5,000 strokes of 49 points with long decimals stay under the point limit but pass 2 MB
    const pts = Array.from(
      { length: 9 },
      (_, i) =>
        [i + 0.123456789012345, i + 0.987654321098765, 0.123456789012345, i + 0.5] as [
          number,
          number,
          number,
          number,
        ],
    );
    const strokes = Array.from({ length: INK_CONFIG.maxStrokes }, () => ({ pts }));
    expect(checkInk(doc(strokes))).toEqual({ ok: false, reason: 'TOO_LARGE' });
  });

  it('refuses too many strokes', () => {
    const strokes = Array.from({ length: INK_CONFIG.maxStrokes + 1 }, () => ({ pts: [] }));
    expect(checkInk(doc(strokes))).toEqual({ ok: false, reason: 'TOO_LARGE' });
  });

  it('knows an empty page', () => {
    expect(hasInk(doc([]))).toBe(false);
    expect(hasInk(doc([{ pts: [] }]))).toBe(false);
    expect(hasInk(doc([line(10)]))).toBe(true);
  });
});

describe('splitLines', () => {
  it('cuts by the ruled line height, top to bottom, left to right', () => {
    const lines = splitLines(
      doc([line(120, 200), line(20, 100), line(30, 10), line(110, 10)], { lineHeight: 52 }),
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]!.map((s) => s.pts[0]![0])).toEqual([10, 100]);
    expect(lines[1]!.map((s) => s.pts[0]![0])).toEqual([10, 200]);
  });

  it('without a ruling, a clear gap starts a new line', () => {
    const tall = (y: number): InkDoc['strokes'][number] => ({
      pts: [
        [10, y, 1, 0],
        [20, y + 30, 1, 1],
      ],
    });
    expect(splitLines(doc([tall(10), tall(14), tall(200)]))).toHaveLength(2);
  });
});

describe('render and engines', () => {
  it('draws dark ink on white paper at the model size', () => {
    const grey = renderLineGrey([line(20)], 64, 3);
    expect(grey).toHaveLength(64 * 64);
    expect(Math.min(...grey)).toBeLessThan(60);
    expect(Math.max(...grey)).toBe(255);
    const tensor = greyToTensorData(grey, 0.5, 0.5);
    expect(tensor).toHaveLength(64 * 64 * 3);
    expect(Math.max(...tensor)).toBeCloseTo(1);
  });

  it('the fake engine gives a line of text per written line and can fail on request', async () => {
    const fake = new FakeHandwritingEngine();
    await expect(fake.recognise(doc([line(10), line(80)], { lineHeight: 52 }))).resolves.toBe(
      'fake line 1\nfake line 2',
    );
    fake.failWith = 'TIMEOUT';
    await expect(fake.recognise(doc([line(10)]))).rejects.toBeInstanceOf(HandwritingEngineError);
  });

  it('with no model installed the engine says so and conversion stays off', async () => {
    const none = new UnavailableEngine();
    expect(await none.isAvailable()).toBe(false);
    await expect(none.recognise()).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
  });
});
