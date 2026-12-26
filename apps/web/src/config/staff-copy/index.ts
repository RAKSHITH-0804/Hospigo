import { withTerms } from '@/lib/terminology/terms-core';
import { activityCopy } from './activity';
import { billingCopy } from './billing';
import { coreCopy } from './core';
import { investigationsCopy } from './investigations';
import { ipdCopy } from './ipd';
import { notificationsCopy } from './notifications';
import { opdCopy } from './opd';
import { pharmacyCopy } from './pharmacy';
import { radiologyCopy } from './radiology';
import { searchCopy } from './search';

/**
 * Typed defaults for staff (/app, /admin) UI copy, one file per module (core, opd, pharmacy,
 * radiology). Pages read from here; components take labels as props.
 */
const baseCopy = {
  ...coreCopy,
  activity: activityCopy,
  billingArea: billingCopy,
  opd: opdCopy,
  investigations: investigationsCopy,
  notifications: notificationsCopy,
  pharmacy: pharmacyCopy,
  radiology: radiologyCopy,
  ipd: ipdCopy,
  search: searchCopy,
} as const;

/**
 * The central copy accessor. Every screen and every print caption reads its words from here; the
 * hospital's own words for the terms (Step 2.1g) are applied on the way out, the standard words
 * stay as the fallback.
 */
export const staffCopy: typeof baseCopy = withTerms(baseCopy, baseCopy.terms.keys);

export type StaffCopy = typeof baseCopy;

/** Map a role code to human wording; unknown codes are title-cased. */
export function formatRoleLabel(code: string): string {
  const mapped = (staffCopy.roleLabels as Record<string, string>)[code];
  if (mapped) {
    return mapped;
  }
  return code
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

/** Join several role codes with a comma using readable labels. */
export function formatRoleLabels(codes: string[]): string {
  if (!codes.length) {
    return '—';
  }
  return codes.map(formatRoleLabel).join(', ');
}
