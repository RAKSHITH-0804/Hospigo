import { PHARMACY_PERMISSION } from '../pharmacy-stock/pharmacy-stock.config';
/** Pharmacy P2a(a): the prescription inbox. No screen text here (the web has its own copy file). */
export const PHARMACY_RX_CONFIG = {
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  listDefaultPageSize: 25,
  listMaxPageSize: 100,
  searchMaxLength: 60,
  /** With filter=all the list also reaches this many days back beyond the validity (expired prescriptions). */
  expiredLookbackDays: 14,
  /** The most prescriptions read for one list (a branch holds a few hundred in a validity window). */
  candidateCap: 1000,
  viewLogPageSize: 50,
  /** Phone digits shown in the list; the rest is masked (the full number is shown when a prescription is opened). */
  phoneVisibleDigits: 4,
  /** The shortest phone search (digits). */
  phoneSearchMinDigits: 3,
  filters: ['open', 'all'] as const,
} as const;

export type RxFilter = (typeof PHARMACY_RX_CONFIG.filters)[number];

/** What can be stored on a line. Expired is never stored. */
export const RX_LINE_STATES = [
  'PENDING',
  'GIVEN',
  'PARTLY_GIVEN',
  'NOT_TAKEN',
  'BOUGHT_OUTSIDE',
] as const;
export type RxStoredState = (typeof RX_LINE_STATES)[number];
export type RxLineStatus = RxStoredState | 'EXPIRED';
export type RxStatus = 'OPEN' | 'PARTLY_DISPENSED' | 'COMPLETED' | 'EXPIRED';

/** What a person may mark in this step. GIVEN and PARTLY_GIVEN come with dispensing, later. */
export const RX_MARKABLE_STATES: readonly RxStoredState[] = [
  'PENDING',
  'NOT_TAKEN',
  'BOUGHT_OUTSIDE',
];

export const PHARMACY_RX_PERMISSIONS = {
  inbox: PHARMACY_PERMISSION.inboxRead,
  dispense: PHARMACY_PERMISSION.dispenseWrite,
  print: PHARMACY_PERMISSION.prescriptionsPrint,
  /** the view log is for people who run the pharmacy settings */
  log: PHARMACY_PERMISSION.settingsWrite,
} as const;

export const PHARMACY_RX_AUDIT = {
  mark: { action: 'PHARMACY_RX_LINE_MARK', entityType: 'pharmacy_rx_line_states' },
} as const;

export const PHARMACY_RX_DEFAULT_VALID_DAYS = 3;
