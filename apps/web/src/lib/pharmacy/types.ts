/** Pharmacy medicine master (P1-1): the shapes of the API answers and the route paths. */

export const API_PHARMACY_MEDICINES = '/pharmacy/medicines';

export const PHARMACY_MEDICINE_ROUTES = {
  list: '/api/staff/pharmacy/medicines',
  export: '/api/staff/pharmacy/medicines/export',
} as const;

export type MedicineRow = {
  id: string;
  code: string;
  name: string;
  composition: string | null;
  form: string | null;
  active: boolean;
  strength: string | null;
  /** A code from the API list (`units` of the list answer); the screen only adds words. */
  unit: string | null;
  unitsPerPack: number;
  /** Optional box level: packs in one box. */
  packsPerBox: number | null;
  /** A code from the API list (`packUnits` of the list answer): the name of the pack. */
  packUnit: string | null;
  canBeSoldLoose: boolean;
  manufacturer: string | null;
  /** A code from the API list (`schedules` of the list answer). */
  schedule: string;
  hsnCode: string | null;
  /** GST in basis points (500 = 5%). null = not set yet: the counter will not sell the medicine. */
  gstRateBp: number | null;
  /** Months before expiry when a batch stops being sold; null = the hospital default. */
  expiryStopMonths: number | null;
  reorderLevel: number;
  /** Branches where the medicine is switched off (no entry = on everywhere). */
  disabledBranchIds: string[];
};

type PharmacyBranch = { id: string; code: string; name: string; canEdit: boolean };

export type MedicinesResponse = {
  items: MedicineRow[];
  total: number;
  page: number;
  pageSize: number;
  units: string[];
  packUnits: string[];
  schedules: string[];
  branches: PharmacyBranch[];
};

/** The fields the Add and Edit dialogs send (`code` only when adding). */
export type MedicineInput = {
  code?: string;
  name: string;
  composition: string | null;
  form: string | null;
  strength: string | null;
  unit: string | null;
  unitsPerPack: number;
  packsPerBox: number | null;
  packUnit: string | null;
  canBeSoldLoose: boolean;
  manufacturer: string | null;
  schedule: string;
  hsnCode: string | null;
  gstRateBp: number | null;
  expiryStopMonths: number | null;
  reorderLevel: number;
  active: boolean;
};

export type MedicineActiveFilter = '' | 'true' | 'false';
export type MedicineBranchFilter = '' | 'yes' | 'no';
