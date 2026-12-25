import { isVisitingDoctorOnly } from '@/config/modules/ipd';
import { isPharmacyOnly } from '@/config/modules/pharmacy';
import { radiologyStartHref } from '@/config/radiology-nav';
import { isRadiologyOnly } from '@/config/radiology-permissions';
import { sessionConfig } from '@/config/session';

/** Where the Pharmacy-only staff land (the Pharmacy home). */
const PHARMACY_HOME = '/app/pharmacy';

/**
 * The first page after sign-in for a hospital user. Today everybody sees the dashboard, except
 * staff whose permissions are ALL Pharmacy permissions (a pharmacist has no use for the
 * dashboard); they go straight to the Pharmacy home, if Pharmacy is on for the branch. The same for staff whose
 * permissions are ALL Radiology permissions (radiologist, technician, counter, radiology admin): the first working page of their Radiology menu (the work list for a technician). A pure
 * function: the same permissions always give the same page, and the API still decides every call.
 */
export function landingPathFor(
  permissions: readonly string[] | undefined,
  enabledModuleCodes: readonly string[] | undefined,
): string {
  if (isPharmacyOnly(permissions) && (enabledModuleCodes ?? []).includes('PHARMACY')) {
    return PHARMACY_HOME;
  }
  if (isVisitingDoctorOnly(permissions) && (enabledModuleCodes ?? []).includes('IPD')) {
    return '/app/ipd/tally';
  }
  if (isRadiologyOnly(permissions) && (enabledModuleCodes ?? []).includes('RADIOLOGY')) {
    return radiologyStartHref(permissions);
  }
  return sessionConfig.homeHospital;
}
