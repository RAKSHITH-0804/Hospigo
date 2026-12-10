import type { Metadata } from 'next';
import { PatientForm } from '@/components/patients/patient-form';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import {
  API_PATIENT_FORM_CONFIG,
  API_PATIENT_UHID_NEXT,
  fetchStaffOnServer,
  serverErrorCode,
} from '@/lib/patients/server';
import type { FormConfigResponse, NextUhidResponse } from '@/lib/patients/types';

export const metadata: Metadata = { title: staffCopy.pageTitles.patientRegister };

export default async function NewPatientPage() {
  await requirePermission('patients.registry.write');
  // Both are fetched together: the form fields, and the UHID the next new patient will get (a preview only).
  const [config, nextUhid] = await Promise.all([
    fetchStaffOnServer<FormConfigResponse>(API_PATIENT_FORM_CONFIG),
    fetchStaffOnServer<NextUhidResponse>(API_PATIENT_UHID_NEXT),
  ]);

  return (
    <PatientForm
      mode="register"
      title={staffCopy.pageTitles.patientRegister}
      backHref="/app/patients"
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
