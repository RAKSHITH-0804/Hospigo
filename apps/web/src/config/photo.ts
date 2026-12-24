/** Profile photo (every signed-in person, hospital staff and HQ staff). One place, no magic numbers. */
export const photoConfig = {
  /** The API is the authority (it reads the real bytes); these only keep an absurd file out. */
  maxFileBytes: 2 * 1024 * 1024,
  /** The web server refuses a request body larger than this before reading it (file plus form overhead). */
  bffMaxBodyBytes: 2 * 1024 * 1024 + 65_536,
  /** The file chooser offers JPG and PNG only. */
  accept: 'image/jpeg,image/png',
  /** The cropped square the browser makes and uploads (pixels, and JPEG quality 0 to 1). */
  outputSizePx: 512,
  outputQuality: 0.9,
  /** The crop window is sized in globals.css and measured at run time; this is only the fallback before it is on screen. The zoom range: 1 = the picture just covers the square. */
  fallbackViewPx: 288,
  zoomMax: 4,
  zoomStep: 0.05,
  /** A picture smaller than this on its short side is refused before the crop (the API refuses it too). */
  minSidePx: 64,
  /** Browsers may keep a photo this long (seconds); the address carries the version. */
  cacheSeconds: 86_400,
  /** The only types passed on to the browser. */
  shownTypes: ['image/jpeg', 'image/png'],
} as const;

export type PhotoKind = 'HOSPITAL' | 'HQ';

/** The private address of someone's photo (through the web server, so the token never reaches the browser). */
export function photoSrc(kind: PhotoKind, userId: string, version: string): string {
  const base = kind === 'HQ' ? '/api/staff/indigo/me/photo' : '/api/staff/photo';
  return `${base}/${encodeURIComponent(userId)}?v=${encodeURIComponent(version)}`;
}

export function photoWriteUrl(kind: PhotoKind): string {
  return kind === 'HQ' ? '/api/staff/indigo/me/photo' : '/api/staff/photo';
}
