import { PHARMACY_PERMISSION } from '../pharmacy-stock/pharmacy-stock.config';

/** Pharmacy billing (Parts 8 to 19): limits, permissions and audit names. No screen text here (the web has its own copy file). */
export const PHARMACY_BILLING_CONFIG = {
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  keyHeader: 'idempotency-key',
  keyMin: 8,
  keyMax: 80,
  bulkMax: 500,
  nameMax: 120,
  addressMax: 160,
  cityMax: 60,
  phoneMax: 20,
  emailMax: 120,
  gstinMax: 20,
  footerMax: 300,
  licenceLabelMax: 40,
  licenceNumberMax: 60,
  roundingModes: ['NONE', 'NEAREST', 'DOWN'] as const,
  papers: ['A4', 'A5', 'TEXT'] as const,
  charsMin: 40,
  charsMax: 200,
  numberKinds: ['BILL', 'CREDIT_NOTE', 'RECEIPT'] as const,
} as const;

export type NumberKind = (typeof PHARMACY_BILLING_CONFIG.numberKinds)[number];
export type RoundingMode = (typeof PHARMACY_BILLING_CONFIG.roundingModes)[number];
export type PrintPaper = (typeof PHARMACY_BILLING_CONFIG.papers)[number];

export const PHARMACY_BILLING_PERMISSIONS = {
  /** the profile and billing settings: change */
  settings: PHARMACY_PERMISSION.settingsWrite,
  /** the profile: read (admins who see sales; the counter gets the header through the bill print) */
  profileRead: PHARMACY_PERMISSION.salesRead,
} as const;

export const PHARMACY_BILLING_AUDIT = {
  profile: { action: 'PHARMACY_PROFILE_CHANGE', entityType: 'pharmacy_business_profiles' },
  licence: { action: 'PHARMACY_LICENCE_CHANGE', entityType: 'pharmacy_drug_licences' },
  settings: { action: 'PHARMACY_BILLING_SETTINGS_CHANGE', entityType: 'pharmacy_settings' },
} as const;
