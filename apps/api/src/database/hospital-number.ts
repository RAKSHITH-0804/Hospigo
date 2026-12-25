import type { TenantTx } from './tenant-db';

/** A whole number a hospital sets for itself, kept in `hospital_settings` (each change is a new row). */
export type HospitalNumber = {
  key: string;
  defaultValue: number;
  min: number;
  max: number;
};

/** The newest saved value, or the default when nothing (or something out of range) is saved. */
export async function readHospitalNumber(
  tx: TenantTx,
  tenantId: string,
  setting: HospitalNumber,
): Promise<number> {
  const row = await tx.hospitalSetting.findFirst({
    where: { tenantId, key: setting.key, isActive: true },
    orderBy: { effectiveFrom: 'desc' },
    select: { value: true },
  });
  const value = row?.value;
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= setting.min &&
    value <= setting.max
    ? value
    : setting.defaultValue;
}

/** Saves a new row; two saves of the same instant share one. Answers the row's id. */
export async function writeHospitalNumber(
  tx: TenantTx,
  tenantId: string,
  setting: HospitalNumber,
  value: number,
  now: Date,
): Promise<string> {
  const at = { tenantId, key: setting.key, effectiveFrom: now };
  const row = await tx.hospitalSetting.upsert({
    where: { tenantId_key_effectiveFrom: at },
    create: { ...at, value },
    update: { value },
    select: { id: true },
  });
  return row.id;
}
