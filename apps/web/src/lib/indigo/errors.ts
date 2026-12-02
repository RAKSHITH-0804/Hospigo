import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';

const consoleCopy = staffCopy.admin.console;

/** Map an Indigo / HQ API refusal to a plain field-level message (never upstream prose). */
export function indigoErrorMessage(error: PatientsApiError): string {
  // the API names a field of a branch as `branches.0.accessCode`: the person sees the plain name
  const field = (error.field ?? '').replace(/^branches\.\d+\./, '');
  const reason = error.reason ?? '';
  const byReason = consoleCopy.fieldReasons as Record<string, string>;
  const byField = consoleCopy.fieldLabels as Record<string, string>;

  if (error.code === 'INDIGO_CONFLICT') {
    if (reason === 'ACCESS_CODE_TAKEN' || field.includes('accessCode')) {
      return consoleCopy.accessCodeTaken;
    }
    if (field === 'code' || reason === 'TAKEN') {
      return consoleCopy.hospitalCodeTaken;
    }
    return consoleCopy.taken;
  }

  if (error.code === 'INDIGO_INVALID') {
    if (reason && byReason[reason]) {
      const label = byField[field] ?? (field ? `${field}: ` : '');
      if (field && byField[field]) {
        return `${byField[field]}: ${byReason[reason]}`;
      }
      if (label && !byReason[reason].includes(field)) {
        return `${label}${byReason[reason]}`;
      }
      return byReason[reason];
    }
    if (field && byField[field]) {
      return `${byField[field]}: ${consoleCopy.fieldInvalid}`;
    }
    return consoleCopy.fieldInvalid;
  }

  if (error.code === 'FORBIDDEN') {
    return staffCopy.errors.forbidden;
  }

  return errorMessageFor(error.code) || consoleCopy.createFailed;
}

/** Short message for module save failures. */
export function indigoModulesErrorMessage(error: PatientsApiError): string {
  if (error.code === 'INDIGO_INVALID' || error.code === 'INDIGO_CONFLICT') {
    return indigoErrorMessage(error);
  }
  if (error.code === 'FORBIDDEN') {
    return staffCopy.errors.forbidden;
  }
  return consoleCopy.modulesFailed;
}
