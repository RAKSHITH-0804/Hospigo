/**
 * The purchase order number: a hospital setting with a format such as PO/{FY}/{SEQ}.
 * {FY} is the financial year (2026-27), {SEQ} the running number of that year (5 digits, or {SEQ:n} for n digits).
 * One format function, so the setting check and the numbering can never disagree.
 */
export const PO_NUMBER_FORMAT_DEFAULT = 'PO/{FY}/{SEQ}';
export const PO_NUMBER_FORMAT_MIN = 5;
export const PO_NUMBER_FORMAT_MAX = 40;
const DEFAULT_WIDTH = 5;

export function isValidPoFormat(format: unknown): format is string {
  if (typeof format !== 'string') return false;
  if (format.length < PO_NUMBER_FORMAT_MIN || format.length > PO_NUMBER_FORMAT_MAX) return false;
  if (!/^[A-Za-z0-9/_.{}:-]+$/.test(format)) return false;
  const tokens = format.match(/\{[^{}]*\}/g) ?? [];
  if ((format.match(/\{/g) ?? []).length !== tokens.length) return false;
  if ((format.match(/\}/g) ?? []).length !== tokens.length) return false;
  let seq = 0;
  for (const token of tokens) {
    if (token === '{FY}') continue;
    if (/^\{SEQ(:[1-8])?\}$/.test(token)) {
      seq += 1;
      continue;
    }
    return false;
  }
  return seq === 1;
}

/** 2026 becomes 2026-27. */
export function financialYearLabel(financialYear: number): string {
  return `${financialYear}-${String((financialYear + 1) % 100).padStart(2, '0')}`;
}

/** PO/{FY}/{SEQ} with year 2026 and number 12 gives PO/2026-27/00012. */
export function formatPoNumber(format: string, financialYear: number, sequence: number): string {
  return format
    .replace('{FY}', financialYearLabel(financialYear))
    .replace(/\{SEQ(?::([1-8]))?\}/, (_all, width: string | undefined) =>
      String(sequence).padStart(width ? Number(width) : DEFAULT_WIDTH, '0'),
    );
}
