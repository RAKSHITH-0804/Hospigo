import { staffCopy } from '@/config/staff-copy';

/** A ward with one bed is a single room, so its name alone names the bed. */
export function bedName(ward: string, bedNo: number, bedsInWard: number): string {
  return bedsInWard === 1
    ? ward
    : staffCopy.ipd.bedName.replace('{ward}', ward).replace('{n}', String(bedNo));
}
