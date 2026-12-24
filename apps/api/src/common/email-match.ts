/**
 * "This email address, whatever its case". Prisma does a case-insensitive `equals` with ILIKE, where
 * `_` and `%` stand for any character, so `ravi_kumar@…` would also find `ravixkumar@…`. They are
 * escaped here: every lookup of a person by email goes through this.
 */
export function sameEmail(email: string): { equals: string; mode: 'insensitive' } {
  return { equals: email.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' };
}
