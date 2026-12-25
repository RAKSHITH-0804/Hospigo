import type { ChargeItemKind } from '../../generated/prisma';

/** Step 8b, part B: price change. No UI text here (the web has its own copy file). */
export const OPD_PRICES_CONFIG = {
  listDefaultPageSize: 25,
  listMaxPageSize: 100,
  /** The longest search text that is used. */
  searchMaxLength: 60,
  /** How many versions the history of one price shows. */
  historyLimit: 50,
  /** An author that is an Indigo (HQ) person is shown as this prefix and the name. */
  hqAuthorPrefix: 'HQ: ',
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  /** A price may be scheduled at most this many days ahead (a far date would block every later change). */
  maxDaysAhead: 366,
  /** The earliest date a first price may carry. */
  earliestDate: '2000-01-01',
} as const;

export const PRICE_KINDS = ['REGISTRATION', 'INVESTIGATION', 'DOCTOR_FEE'] as const;
export type PriceKind = (typeof PRICE_KINDS)[number];

export const VISIT_TYPES = ['NEW', 'FOLLOW_UP'] as const;
export type PriceVisitType = (typeof VISIT_TYPES)[number];

/**
 * Which items a price call may touch, and its line in the activity log. Every caller names its own, so the OPD
 * price address can never reach an inpatient procedure.
 */
export type PriceItemRule = {
  kinds: readonly ChargeItemKind[];
  action: string;
  /** Whether the line may hold the old and new amount. */
  amountsInLog: boolean;
  /** Whether the line names the item by its code: without it, a line with no amounts says nothing about which. */
  codeAsLabel: boolean;
};

/** Audit action names (ids and amounts only, never free text). */
export const PRICE_AUDIT = {
  chargeItemPriceChanged: 'OPD_PRICE_CHANGE',
  doctorFeeChanged: 'OPD_DOCTOR_FEE_CHANGE',
} as const;

/** The registration fee and tests: the Prices screen, the Excel upload and the scan catalogue. */
export const OPD_PRICE_ITEMS: PriceItemRule = {
  kinds: ['REGISTRATION', 'INVESTIGATION'],
  action: PRICE_AUDIT.chargeItemPriceChanged,
  amountsInLog: true,
  codeAsLabel: false,
};
