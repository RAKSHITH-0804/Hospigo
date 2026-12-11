/** Pharmacy P1-1: the medicine master. No UI text here (the web has its own copy file). */

/**
 * The units a medicine may be counted in. The API is the one place that knows the list; the web gets it
 * in the answer of GET /pharmacy/medicines and only adds the words for each code.
 */
export const PHARMACY_MEDICINE_UNITS = [
  'TABLET',
  'CAPSULE',
  'ML',
  'GM',
  'MG',
  'DROP',
  'PUFF',
  'AMPOULE',
  'VIAL',
  'SACHET',
  'STRIP',
  'TUBE',
  'BOTTLE',
  'PIECE',
] as const;
export type MedicineUnitCode = (typeof PHARMACY_MEDICINE_UNITS)[number];

/**
 * The names a pack may have (the middle level: unit, PACK, box). The API is the one place that knows the list;
 * the web gets it in the list answer and only adds the words.
 */
export const PHARMACY_PACK_UNITS = [
  'STRIP',
  'BLISTER',
  'BOTTLE',
  'VIAL',
  'TUBE',
  'SACHET',
  'AMPOULE',
  'PACK',
] as const;
export type PackUnitCode = (typeof PHARMACY_PACK_UNITS)[number];

/** A label only for now: nothing in the system changes because of the schedule. */
export const PHARMACY_MEDICINE_SCHEDULES = ['NONE', 'H', 'H1', 'NARCOTIC'] as const;
export type MedicineScheduleCode = (typeof PHARMACY_MEDICINE_SCHEDULES)[number];

export const PHARMACY_MEDICINES_CONFIG = {
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  codePattern: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
  codeMax: 40,
  nameMax: 150,
  compositionMax: 300,
  formMax: 60,
  strengthMax: 60,
  manufacturerMax: 120,
  hsnMax: 20,
  /** Largest pack size and reorder level (far above any real value; keeps the number in range). */
  unitsPerPackMax: 100_000,
  packsPerBoxMax: 10_000,
  reorderLevelMax: 10_000_000,
  /** 100% in basis points (the highest GST slab plus room for a cess is far below this) */
  gstRateBpMax: 10_000,
  expiryStopMonthsMax: 60,
  listDefaultPageSize: 25,
  listMaxPageSize: 100,
  searchMaxLength: 60,
  /** Rows read per round when the whole list is exported (the export itself has no limit). */
  exportPageSize: 2000,
} as const;

export const PHARMACY_MEDICINES_AUDIT = {
  action: 'PHARMACY_MEDICINE_CHANGE',
  entityType: 'medicines',
} as const;

/** The columns of the export and of the import template, in this order (header words are data, not UI text). */
export const PHARMACY_MEDICINE_EXPORT_COLUMNS = [
  { key: 'code', header: 'Code' },
  { key: 'name', header: 'Name' },
  { key: 'composition', header: 'Composition' },
  { key: 'form', header: 'Form' },
  { key: 'active', header: 'Active' },
  { key: 'strength', header: 'Strength' },
  { key: 'unit', header: 'Unit' },
  { key: 'unitsPerPack', header: 'Units per pack' },
  { key: 'manufacturer', header: 'Manufacturer' },
  { key: 'schedule', header: 'Schedule' },
  { key: 'hsnCode', header: 'HSN code' },
  { key: 'reorderLevel', header: 'Reorder level' },
  { key: 'packsPerBox', header: 'Packs per box' },
  { key: 'packUnit', header: 'Pack unit' },
  { key: 'canBeSoldLoose', header: 'Sold loose' },
  { key: 'gstRatePercent', header: 'GST %' },
  { key: 'expiryStopMonths', header: 'Expiry stop months' },
] as const;

export function isPackUnit(value: string): value is PackUnitCode {
  return (PHARMACY_PACK_UNITS as readonly string[]).includes(value);
}

export function isMedicineUnit(value: string): value is MedicineUnitCode {
  return (PHARMACY_MEDICINE_UNITS as readonly string[]).includes(value);
}

export function isMedicineSchedule(value: string): value is MedicineScheduleCode {
  return (PHARMACY_MEDICINE_SCHEDULES as readonly string[]).includes(value);
}
