/** Shapes aligned with docs/reference/api-opd.md and the patients API DTOs. */

/** Years, months and days from the date of birth to today (worked out by the API). */
export type AgeParts = { years: number; months: number; days: number };

export type PatientSearchItem = {
  id: string;
  uhid: string;
  name: string;
  gender: string | null;
  dateOfBirth: string | null;
  ageYears: number | null;
  age?: AgeParts | null;
  dobIsEstimated: boolean;
  phone: string | null;
  registeredBranchId: string;
  registeredBranchName?: string;
  createdAt?: string;
  isActive: boolean;
};

export type PatientSearchResponse = {
  items: PatientSearchItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type PatientListItem = PatientSearchItem & {
  createdAt: string;
  registeredBranchName: string;
};

export type PatientListResponse = {
  items: PatientListItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type FormConfigField = {
  key?: string;
  code?: string;
  label: string;
  dataType: string;
  required: boolean;
  sortOrder: number;
  section?: string;
  options?: Array<{ id: string; label: string; sortOrder: number }>;
};

export type FormConfigResponse = { fields: FormConfigField[] };

export type CustomFieldValue = {
  code: string;
  valueText?: string | null;
  valueNumber?: number | null;
  valueDate?: string | null;
  optionId?: string | null;
  optionLabel?: string | null;
};

export type PatientDetail = {
  id: string;
  uhid: string;
  name: string;
  gender: string | null;
  dateOfBirth: string | null;
  ageYears: number | null;
  age?: AgeParts | null;
  dobIsEstimated: boolean;
  /** The person who registered the patient (printed on the slip and the card). */
  createdByName?: string;
  /** When the patient was registered (the patient file label prints the date). */
  createdAt?: string;
  phone: string | null;
  email: string | null;
  addressStreet: string | null;
  addressCross: string | null;
  addressArea: string | null;
  addressCity: string | null;
  addressState: string | null;
  addressPincode: string | null;
  registeredBranchId: string;
  isActive: boolean;
  customFieldValues: CustomFieldValue[];
};

export type DuplicateMatch = { id: string; uhid: string; name: string };

export type UhidStartNumberResponse = {
  nextNumber: number;
  nextUhidPreview: string;
  resetRule: string;
  periodYear: number;
  periodLabel: string | null;
};

/** The preview the register screen shows (never the number that is finally given). */
export type NextUhidResponse = { nextUhidPreview: string };

export type RegisterPatientBody = {
  name: string;
  gender?: string;
  dateOfBirth?: string;
  ageYears?: number;
  ageMonths?: number;
  ageDays?: number;
  phone?: string;
  email?: string;
  addressStreet?: string;
  addressCross?: string;
  addressArea?: string;
  addressCity?: string;
  addressState?: string;
  addressPincode?: string;
  customFieldValues?: CustomFieldValue[];
  confirmDuplicate?: boolean;
};

/** API fieldErrors codes (docs/reference/api-opd.md). */
export type PatientFieldErrorCode = 'REQUIRED' | 'INVALID' | 'AGE_AND_DOB_BOTH' | 'DOB_KNOWN';
