/**
 * The square crop of a profile photo, as plain numbers (no screen needed, so it is easy to test).
 * The picture is scaled so its SHORT side covers the square view at zoom 1; zoom enlarges it; the
 * offset moves it from the centre. The offset is always limited so the picture covers the whole view.
 */
export type CropState = { zoom: number; x: number; y: number };

export function coverScale(naturalWidth: number, naturalHeight: number, view: number): number {
  return view / Math.min(naturalWidth, naturalHeight);
}

/** Keeps the picture covering the view: no empty corner can be saved. */
export function clampCrop(
  state: CropState,
  naturalWidth: number,
  naturalHeight: number,
  view: number,
  zoomMax: number,
): CropState {
  const zoom = Math.min(Math.max(state.zoom, 1), zoomMax);
  const scale = coverScale(naturalWidth, naturalHeight, view) * zoom;
  const maxX = Math.max((naturalWidth * scale - view) / 2, 0);
  const maxY = Math.max((naturalHeight * scale - view) / 2, 0);
  return {
    zoom,
    x: Math.min(Math.max(state.x, -maxX), maxX),
    y: Math.min(Math.max(state.y, -maxY), maxY),
  };
}

/** The part of the original picture inside the view (a square), in original pixels. */
export function sourceSquare(
  state: CropState,
  naturalWidth: number,
  naturalHeight: number,
  view: number,
): { sx: number; sy: number; size: number } {
  const scale = coverScale(naturalWidth, naturalHeight, view) * state.zoom;
  return {
    sx: naturalWidth / 2 - (view / 2 + state.x) / scale,
    sy: naturalHeight / 2 - (view / 2 + state.y) / scale,
    size: view / scale,
  };
}

/** Draws the chosen square into a new JPEG (white behind a transparent PNG). */
export async function cropToJpeg(
  image: CanvasImageSource & { naturalWidth: number; naturalHeight: number },
  state: CropState,
  view: number,
  outputSize: number,
  quality: number,
): Promise<Blob | null> {
  const { sx, sy, size } = sourceSquare(state, image.naturalWidth, image.naturalHeight, view);
  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const context = canvas.getContext('2d');
  if (!context) {
    return null;
  }
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, outputSize, outputSize);
  context.drawImage(image, sx, sy, size, size, 0, 0, outputSize, outputSize);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}
