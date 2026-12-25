import { RADIOLOGY_PERMISSION } from '@/config/radiology-permissions';
import { IPD_SETUP_HREF } from '@/lib/ipd/routes';

/**
 * The bell's registry: ONE entry per kind of "something is waiting for you". A new kind later is one entry here (and
 * its words in staff-copy/notifications.ts); the bell, the poll, the badge and the panel need nothing else.
 *
 * Who is asked is decided here from the person's permissions and the modules that are on; the API checks the same
 * rights again on every route, so a person without them would get a refusal, never a number.
 */

export type NotificationId =
  | 'refunds'
  | 'leave'
  | 'scanReports'
  | 'ipdScanReports'
  | 'ipdRefunds'
  | 'ipdCancellations'
  | 'ipdDiscounts'
  | 'ipdVisitFees';

/** The picture in the panel (the bell component maps each name to an icon). */
export type NotificationIcon = 'refund' | 'leave' | 'report' | 'cancel' | 'discount' | 'fee';

export type NotificationSource = {
  id: NotificationId;
  icon: NotificationIcon;
  /** The route that answers with the number (a Next route handler, never the API directly). */
  endpoint: string;
  /** Reads the number out of the answer; null when the answer is not what was expected (the last number stays). */
  readCount: (answer: unknown) => number | null;
  /** Where the line in the panel leads. */
  href: string;
  /** Every one of these permissions is needed, unless `anyOne` says one is enough. */
  permissions: readonly string[];
  /** One of them is enough: two rights decide different things of this one kind. */
  anyOne?: boolean;
  /** The module that must be on, when the kind belongs to one. */
  module?: string;
  /** A short message appears when the number rises (the refund requests). */
  toastOnRise?: boolean;
};

const countOf = (answer: unknown): number | null =>
  typeof answer === 'object' &&
  answer !== null &&
  typeof (answer as { count?: unknown }).count === 'number'
    ? (answer as { count: number }).count
    : null;

/** How many of the unseen reports are of inpatient orders; null when the answer is not what was expected. */
const inpatientReports = (answer: unknown): number | null => {
  const found = answer as { visits?: unknown; admissions?: Array<{ reports: number }> } | null;
  return Array.isArray(found?.visits)
    ? (found.admissions ?? []).reduce((total, a) => total + a.reports, 0)
    : null;
};

export const NOTIFICATION_SOURCES: readonly NotificationSource[] = [
  {
    id: 'refunds',
    icon: 'refund',
    endpoint: '/api/staff/opd/refund-requests/pending-count',
    readCount: countOf,
    href: '/app/billing/refunds',
    permissions: ['opd.refunds.approve'],
    toastOnRise: true,
  },
  {
    id: 'leave',
    icon: 'leave',
    endpoint: '/api/staff/opd/leave-requests/pending-count',
    readCount: countOf,
    href: '/app/administration/doctors',
    permissions: ['opd.doctors.write'],
  },
  {
    id: 'scanReports',
    icon: 'report',
    endpoint: '/api/staff/radiology/notices',
    // outpatient ones only: the reports of inpatients are counted by the next kind
    readCount: (answer) => {
      const inpatient = inpatientReports(answer);
      const all = countOf(answer);
      return inpatient === null || all === null ? null : all - inpatient;
    },
    href: '/app/opd',
    // a doctor who may read scan reports (the API gives only their own)
    permissions: [RADIOLOGY_PERMISSION.reportRead, 'opd.notes.write'],
    module: 'RADIOLOGY',
  },
  {
    id: 'ipdScanReports',
    icon: 'report',
    endpoint: '/api/staff/radiology/notices',
    readCount: inpatientReports,
    href: '/app/ipd/reports',
    permissions: [RADIOLOGY_PERMISSION.reportRead, 'ipd.admissions.read', 'ipd.sheets.read'],
    module: 'RADIOLOGY',
  },
  // Inpatient: the numbers of the active branch, the same ones the dashboards show
  {
    id: 'ipdRefunds',
    icon: 'refund',
    endpoint: '/api/staff/ipd/waiting/refunds',
    readCount: countOf,
    href: '/app/ipd/refunds',
    permissions: ['ipd.refunds.approve'],
    module: 'IPD',
    toastOnRise: true,
  },
  {
    id: 'ipdCancellations',
    icon: 'cancel',
    endpoint: '/api/staff/ipd/waiting/cancellations',
    readCount: countOf,
    href: '/app/ipd/refunds',
    // an admission is decided with the first, an order with the second
    permissions: ['ipd.setup.write', 'ipd.discounts.approve'],
    anyOne: true,
    module: 'IPD',
    toastOnRise: true,
  },
  {
    id: 'ipdDiscounts',
    icon: 'discount',
    endpoint: '/api/staff/ipd/waiting/discounts',
    readCount: countOf,
    // the IPD dashboard links to each of those patient files
    href: '/app/ipd',
    permissions: ['ipd.discounts.approve'],
    module: 'IPD',
  },
  {
    id: 'ipdVisitFees',
    icon: 'fee',
    endpoint: '/api/staff/ipd/waiting/visit-fees',
    readCount: countOf,
    href: IPD_SETUP_HREF,
    permissions: ['ipd.setup.write'],
    module: 'IPD',
  },
];

/** The kinds this person is asked about, from their permissions and the modules that are on. */
export function notificationIdsFor(
  permissions: readonly string[] | undefined,
  enabledModules: readonly string[] | undefined,
): NotificationId[] {
  return NOTIFICATION_SOURCES.filter(
    (source) =>
      source.permissions[source.anyOne ? 'some' : 'every']((p) => permissions?.includes(p)) &&
      (!source.module || (enabledModules ?? []).includes(source.module)),
  ).map((source) => source.id);
}
