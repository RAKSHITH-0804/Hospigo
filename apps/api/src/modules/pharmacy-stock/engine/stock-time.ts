import type { TenantTx } from '../../../database/tenant-db';
import { localDate } from '../../opd-prices/local-date';

/** Pharmacy must work with OPD switched off, so a hospital without OPD settings uses this zone. */
export const DEFAULT_HOSPITAL_ZONE = 'Asia/Kolkata';

/**
 * The hospital time zone: opd_settings.timezone (the only place a hospital zone lives today), else
 * Asia/Kolkata. ONE helper; the database function pharmacy_zone does the same for its backstop.
 */
export async function hospitalZone(tx: TenantTx, tenantId: string): Promise<string> {
  const row = await tx.opdSettings.findUnique({ where: { tenantId }, select: { timezone: true } });
  return row?.timezone?.trim() ? row.timezone : DEFAULT_HOSPITAL_ZONE;
}

/** The financial year (April to March) of a date YYYY-MM-DD, as the year it starts in. Mirrors pharmacy_financial_year. */
export function financialYearOf(date: string): number {
  const [year, month] = date.split('-').map(Number) as [number, number];
  return month >= 4 ? year : year - 1;
}

/** The hospital calendar day (YYYY-MM-DD) at a moment. */
export function hospitalToday(now: Date, zone: string): string {
  return localDate(now, zone);
}

/** A date as YYYY-MM-DD (the one place that writes the format). */
export const isoDate = (d: Date): string => d.toISOString().slice(0, 10);
