import type { ImageType } from '../images/images.config';

/** Profile photo rules. One place, no magic numbers. The browser crops to a square before it uploads. */
export const PHOTO_LIMITS = {
  /** Largest file accepted (bytes): 2 MB. */
  maxBytes: 2 * 1024 * 1024,
  /** Shortest side (pixels): smaller than this is a smudge in the chip and on the profile. */
  minSidePx: 64,
  /** Longest side (pixels): refuses pictures built to use up memory when drawn. */
  maxSidePx: 4000,
} as const;

/** JPG or PNG only, decided by the real bytes of the file. */
export const PHOTO_TYPES: readonly ImageType[] = ['image/jpeg', 'image/png'];

/** The file is a person's face: a browser may keep it for a day, never share it. */
export const PHOTO_CACHE_SECONDS = 86_400;

/** The storage place of the photos of HQ people (they belong to no hospital). */
export const HQ_PHOTO_PREFIX = 'hq';

export const USER_PHOTO_AUDIT = {
  add: 'USER_PHOTO_ADD',
  change: 'USER_PHOTO_CHANGE',
  remove: 'USER_PHOTO_REMOVE',
  entityType: 'USER_PHOTO',
} as const;
