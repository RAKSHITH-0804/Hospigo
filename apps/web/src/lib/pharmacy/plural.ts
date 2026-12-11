/**
 * "1 days left" -> "1 day left". Copy lines hold the plural wording ("{n} days left"); when the number is exactly 1 the
 * counted word is put in the singular. Only the nouns Pharmacy counts are known here.
 */
const SINGULAR: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bmedicines\b/g, 'medicine'],
  [/\bbatches\b/g, 'batch'],
  [/\bcredit notes\b/g, 'credit note'],
  [/\bprescriptions\b/g, 'prescription'],
  [/\bcustomers\b/g, 'customer'],
  [/\bunits\b/g, 'unit'],
  [/\bitems\b/g, 'item'],
  [/\bdays\b/g, 'day'],
  [/\bbills\b/g, 'bill'],
  [/\bpacks\b/g, 'pack'],
];

export function oneIfOne(text: string, n: number): string {
  return n === 1 ? SINGULAR.reduce((t, [pattern, word]) => t.replace(pattern, word), text) : text;
}
