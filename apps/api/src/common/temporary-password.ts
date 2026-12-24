import { randomInt } from 'node:crypto';

/** No look-alike characters (0 O 1 l I). */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export const TEMPORARY_PASSWORD_LENGTH = 14;

/**
 * A one-time password made by the server for a person who has none yet (the first Super Admin of a hospital, an HQ
 * person, staff uploaded by Indigo). It is shown once to the person who asked for it, never emailed, never logged and
 * never stored in the clear. The person must change it at the first sign-in.
 */
export function temporaryPassword(): string {
  let out = '';
  for (let i = 0; i < TEMPORARY_PASSWORD_LENGTH; i += 1) {
    out += ALPHABET[randomInt(ALPHABET.length)];
  }
  // one of each kind, so every password rule passes
  return `${out.slice(0, -3)}a7K`;
}
