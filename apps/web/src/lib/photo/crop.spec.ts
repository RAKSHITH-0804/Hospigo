import { clampCrop, coverScale, sourceSquare } from '@/lib/photo/crop';

const VIEW = 300;

describe('photo crop math', () => {
  it('scales the short side to cover the square at zoom 1', () => {
    expect(coverScale(1200, 600, VIEW)).toBe(0.5);
    expect(coverScale(600, 1200, VIEW)).toBe(0.5);
  });

  it('at zoom 1 and no move the centre square of the picture is taken', () => {
    const { sx, sy, size } = sourceSquare({ zoom: 1, x: 0, y: 0 }, 1200, 600, VIEW);
    expect(size).toBe(600);
    expect(sx).toBe(300);
    expect(sy).toBe(0);
  });

  it('zooming in takes a smaller part; moving the picture right shows its left side', () => {
    const zoomed = sourceSquare({ zoom: 2, x: 0, y: 0 }, 1000, 1000, VIEW);
    expect(zoomed.size).toBe(500);
    expect(zoomed.sx).toBe(250);
    const moved = sourceSquare({ zoom: 2, x: 100, y: 0 }, 1000, 1000, VIEW);
    expect(moved.sx).toBeLessThan(zoomed.sx);
  });

  it('never leaves an empty corner: the move and the zoom are limited', () => {
    const wide = clampCrop({ zoom: 1, x: 9999, y: 9999 }, 1200, 600, VIEW, 4);
    // the short side exactly covers the view, so it cannot move up or down; the long side can move 150 px
    expect(wide.y).toBe(0);
    expect(wide.x).toBe(150);
    const over = clampCrop({ zoom: 99, x: -9999, y: 0 }, 1000, 1000, VIEW, 4);
    expect(over.zoom).toBe(4);
    expect(over.x).toBe(-450);
    const under = clampCrop({ zoom: 0.2, x: 5, y: 5 }, 1000, 1000, VIEW, 4);
    expect(under).toEqual({ zoom: 1, x: 0, y: 0 });
    // the taken square always lies inside the picture
    const { sx, sy, size } = sourceSquare(over, 1000, 1000, VIEW);
    expect(sx).toBeGreaterThanOrEqual(0);
    expect(sy).toBeGreaterThanOrEqual(0);
    expect(sx + size).toBeLessThanOrEqual(1000);
    expect(sy + size).toBeLessThanOrEqual(1000);
  });
});
