import type { InkStroke } from '../strokes';

/** Draws one line of writing as a grey picture (white paper, dark ink) the size the recognition model reads. */
export function renderLineGrey(strokes: InkStroke[], size: number, penWidth: number): Uint8Array {
  const grey = new Uint8Array(size * size).fill(255);
  const pts = strokes.flatMap((s) => s.pts);
  if (pts.length === 0) {
    return grey;
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(Math.max(...xs) - minX, 1);
  const h = Math.max(Math.max(...ys) - minY, 1);
  // keep the shape of the writing: one scale for both directions, then centre it
  const margin = Math.round(size * 0.06);
  const scale = Math.min((size - 2 * margin) / w, (size - 2 * margin) / h);
  const offX = (size - w * scale) / 2;
  const offY = (size - h * scale) / 2;
  const to = (p: [number, number, number, number]): [number, number] => [
    (p[0] - minX) * scale + offX,
    (p[1] - minY) * scale + offY,
  ];
  const radius = Math.max(penWidth / 2, 0.75);
  const dot = (cx: number, cy: number) => {
    const x0 = Math.max(0, Math.floor(cx - radius - 1));
    const x1 = Math.min(size - 1, Math.ceil(cx + radius + 1));
    const y0 = Math.max(0, Math.floor(cy - radius - 1));
    const y1 = Math.min(size - 1, Math.ceil(cy + radius + 1));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        const v = Math.round(255 * Math.min(1, Math.max(0, d - radius + 0.5)));
        const i = y * size + x;
        grey[i] = Math.min(grey[i] as number, v);
      }
    }
  };
  for (const stroke of strokes) {
    let prev: [number, number] | null = null;
    for (const p of stroke.pts) {
      const cur = to(p);
      if (prev) {
        const steps = Math.max(1, Math.ceil(Math.hypot(cur[0] - prev[0], cur[1] - prev[1])));
        for (let i = 1; i <= steps; i += 1) {
          dot(
            prev[0] + ((cur[0] - prev[0]) * i) / steps,
            prev[1] + ((cur[1] - prev[1]) * i) / steps,
          );
        }
      } else {
        dot(cur[0], cur[1]);
      }
      prev = cur;
    }
  }
  return grey;
}

/** Grey picture to the model input: three equal channels, (value / 255 - mean) / std. */
export function greyToTensorData(grey: Uint8Array, mean: number, std: number): Float32Array {
  const plane = grey.length;
  const out = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i += 1) {
    const v = ((grey[i] as number) / 255 - mean) / std;
    out[i] = v;
    out[plane + i] = v;
    out[2 * plane + i] = v;
  }
  return out;
}
