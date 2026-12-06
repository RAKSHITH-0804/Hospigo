import { postFileOnce } from '@/lib/imports/client';
import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import {
  PHARMACY_OPENING_ROUTES as R,
  type OpeningDetail,
  type OpeningImport,
  type OpeningList,
} from './opening-types';

/** Browser calls to the Next route handlers of the opening stock import. Tokens never reach the browser. */

export const openingErrorsHref = (id: string): string =>
  `${R.list}/${encodeURIComponent(id)}/errors`;

export const listOpeningImports = (): Promise<PatientsApiResult<OpeningList>> =>
  patientsApi<OpeningList>(R.list);

export const getOpeningImport = (id: string): Promise<PatientsApiResult<OpeningDetail>> =>
  patientsApi<OpeningDetail>(`${R.list}/${encodeURIComponent(id)}?filter=errors`);

export const uploadOpeningImport = (file: File): Promise<PatientsApiResult<OpeningImport>> =>
  postFileOnce<OpeningImport>(R.list, file, false);

export const approveOpeningImport = (id: string): Promise<PatientsApiResult<OpeningImport>> =>
  patientsApi<OpeningImport>(`${R.list}/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: {},
  });

export const undoOpeningImport = (id: string): Promise<PatientsApiResult<OpeningImport>> =>
  patientsApi<OpeningImport>(`${R.list}/${encodeURIComponent(id)}/undo`, {
    method: 'POST',
    body: {},
  });
