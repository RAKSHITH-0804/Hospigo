import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import type { InkColumn, InkDoc, InkFieldView } from './ink';
import { INK_URL_FIELD } from './ink';
import type {
  CompleteResponse,
  ConsultationResponse,
  MedicineSearchResponse,
  NoteBody,
  PrescriptionItemPayload,
  QueueResponse,
  StartResponse,
  VitalsReadingPayload,
  VitalsResponse,
} from './clinical-types';

/** Next route handlers that proxy the clinical API. Browsers never see tokens. */
export const OPD_QUEUE_API = '/api/staff/opd/queue';
export const OPD_MEDICINES_API = '/api/staff/opd/medicines';

const visitApi = (visitId: string, tail = ''): string =>
  `/api/staff/opd/visits/${encodeURIComponent(visitId)}${tail}`;

export function consultPath(visitId: string): string {
  return `/app/opd/visits/${encodeURIComponent(visitId)}/consult`;
}

export function vitalsPath(visitId: string): string {
  return `/app/opd/visits/${encodeURIComponent(visitId)}/vitals`;
}

export function loadQueue(
  signal?: AbortSignal,
  doctorProfileId?: string,
  allBranches = false,
): Promise<PatientsApiResult<QueueResponse>> {
  const parts = [
    doctorProfileId ? `doctorProfileId=${encodeURIComponent(doctorProfileId)}` : '',
    allBranches ? 'branch=ALL' : '',
  ].filter(Boolean);
  const query = parts.length > 0 ? `?${parts.join('&')}` : '';
  return patientsApi<QueueResponse>(`${OPD_QUEUE_API}${query}`, { signal });
}

export function startConsultation(visitId: string): Promise<PatientsApiResult<StartResponse>> {
  return patientsApi<StartResponse>(visitApi(visitId, '/start'), { method: 'POST', body: {} });
}

export function saveNote(
  visitId: string,
  note: NoteBody,
): Promise<PatientsApiResult<ConsultationResponse>> {
  return patientsApi<ConsultationResponse>(visitApi(visitId, '/consultation'), {
    method: 'PUT',
    body: note,
  });
}

/** Saves the pen writing of one block (strokes first; the conversion to text runs in the background). */
export function saveInk(
  visitId: string,
  column: InkColumn,
  body: { strokes: InkDoc } | { source: 'TYPED' },
): Promise<PatientsApiResult<{ field: InkColumn; ink: InkFieldView | null }>> {
  return patientsApi<{ field: InkColumn; ink: InkFieldView | null }>(
    visitApi(visitId, `/consultation/ink/${INK_URL_FIELD[column]}`),
    { method: 'PUT', body },
  );
}

/** Where the conversion of the doctor's pen writing stands (no strokes). Asked while a block says Converting. */
export function loadInkStatus(
  visitId: string,
  signal?: AbortSignal,
): Promise<
  PatientsApiResult<{
    ink: Partial<
      Record<InkColumn, Pick<InkFieldView, 'status' | 'convertedText' | 'updatedAt' | 'source'>>
    >;
  }>
> {
  return patientsApi(visitApi(visitId, '/consultation/ink-status'), { signal });
}

/** "Convert again": the saved writing of one block is read once more. */
export function convertInkAgain(
  visitId: string,
  column: InkColumn,
): Promise<PatientsApiResult<{ field: InkColumn; ink: InkFieldView | null }>> {
  return patientsApi<{ field: InkColumn; ink: InkFieldView | null }>(
    visitApi(visitId, `/consultation/ink/${INK_URL_FIELD[column]}/convert`),
    { method: 'POST', body: {} },
  );
}

export function savePrescription(
  visitId: string,
  items: PrescriptionItemPayload[],
): Promise<PatientsApiResult<ConsultationResponse>> {
  return patientsApi<ConsultationResponse>(visitApi(visitId, '/prescription'), {
    method: 'PUT',
    body: { items },
  });
}

export function completeConsultation(
  visitId: string,
): Promise<PatientsApiResult<CompleteResponse>> {
  return patientsApi<CompleteResponse>(visitApi(visitId, '/complete'), {
    method: 'POST',
    body: {},
  });
}

export function addAddendum(
  visitId: string,
  body: { text: string; reason: string },
): Promise<PatientsApiResult<ConsultationResponse>> {
  return patientsApi<ConsultationResponse>(visitApi(visitId, '/consultation/addenda'), {
    method: 'POST',
    body,
  });
}

/** An Admin changes a COMPLETED note as a new version (a reason is required). */
export function amendConsultation(
  visitId: string,
  body: {
    reason: string;
    complaints?: string;
    diagnosis?: string;
    advice?: string;
    followUpDate?: string;
    /** The whole prescription as it should be; left out when it is not changed. */
    prescription?: PrescriptionItemPayload[];
    /** Pen writing to change (the older writing is kept as a version). */
    ink?: Partial<
      Record<'symptoms' | 'diagnosis' | 'advice', { strokes: InkDoc } | { source: 'TYPED' }>
    >;
  },
): Promise<PatientsApiResult<ConsultationResponse>> {
  return patientsApi<ConsultationResponse>(visitApi(visitId, '/consultation/amend'), {
    method: 'POST',
    body,
  });
}

export function recordVitals(
  visitId: string,
  readings: VitalsReadingPayload[],
): Promise<PatientsApiResult<VitalsResponse>> {
  return patientsApi<VitalsResponse>(visitApi(visitId, '/vitals'), {
    method: 'POST',
    body: { readings },
  });
}

export function searchMedicines(
  q: string,
  limit: number,
  signal?: AbortSignal,
): Promise<PatientsApiResult<MedicineSearchResponse>> {
  return patientsApi<MedicineSearchResponse>(
    `${OPD_MEDICINES_API}?q=${encodeURIComponent(q)}&limit=${limit}`,
    { signal },
  );
}
