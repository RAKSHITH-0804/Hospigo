import type { Metadata } from 'next';
import { PatientForm } from '@/components/patients/patient-form';
import { PATIENT_LOOKUP_SIZE, PatientListSort } from '@/config/patients';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import {
  API_PATIENT_FORM_CONFIG,
  API_PATIENTS,
  API_PATIENT_UHID_NEXT,
  fetchStaffOnServer,
  serverErrorCode,
} from '@/lib/patients/server';
import type {
  FormConfigResponse,
  NextUhidResponse,
  PatientListResponse,
} from '@/lib/patients/types';

export const metadata: Metadata = { title: staffCopy.pageTitles.patientRegister };

export default async function NewPatientPage() {
  const session = await requirePermission('patients.registry.write');
  // Fetched together: the form fields, the UHID the next new patient will get (a preview only) and, for a
  // person who may read the register, the latest patients for the lookup beside the form.
  const [config, nextUhid, recent] = await Promise.all([
    fetchStaffOnServer<FormConfigResponse>(API_PATIENT_FORM_CONFIG),
    fetchStaffOnServer<NextUhidResponse>(API_PATIENT_UHID_NEXT),
    session.permissions?.includes('patients.registry.read')
      ? fetchStaffOnServer<PatientListResponse>(API_PATIENTS, {
          sort: PatientListSort.NEWEST,
          page: 1,
          pageSize: PATIENT_LOOKUP_SIZE,
        })
      : Promise.resolve(null),
  ]);

  return (
    <PatientForm
      mode="register"
      title={staffCopy.pageTitles.patientRegister}
      backHref="/app/patients"
      recent={recent?.status === 'ok' ? recent.data.items : undefined}
      boot={
        config.status === 'ok'
          ? {
              fields: config.data.fields,
              nextUhid: nextUhid.status === 'ok' ? nextUhid.data.nextUhidPreview : null,
            }
          : { failure: { code: serverErrorCode(config) } }
      }
    />
  );
}
