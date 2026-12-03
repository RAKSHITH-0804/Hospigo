import { PHARMACY_PERMISSION_PREFIX } from '@/config/modules/pharmacy';
import { sessionConfig } from '@/config/session';

/** Where the Pharmacy-only staff land (the Pharmacy home). */
const PHARMACY_HOME = '/app/pharmacy';

/**
 * The first page after sign-in for a hospital user. Today everybody sees the dashboard, except
 * staff whose permissions are ALL Pharmacy permissions (a pharmacist has no use for the
 * dashboard); they go straight to the Pharmacy home, if Pharmacy is on for the branch. A pure
 * function: the same permissions always give the same page, and the API still decides every call.
 */
export function landingPathFor(
  permissions: readonly string[] | undefined,
  enabledModuleCodes: readonly string[] | undefined,
): string {
  const held = permissions ?? [];
  const pharmacyOnly =
    held.length > 0 && held.every((code) => code.startsWith(PHARMACY_PERMISSION_PREFIX));
  if (pharmacyOnly && (enabledModuleCodes ?? []).includes('PHARMACY')) {
    return PHARMACY_HOME;
  }
  return sessionConfig.homeHospital;
}
