import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import {
  PHARMACY_TRANSFER_ROUTES as R,
  type NoticeList,
  type TransferBox,
  type TransferDetail,
  type TransferLineInput,
  type TransferList,
} from './transfer-types';

/** Browser calls to the Next route handlers of the transfers and notices. Tokens never reach the browser. */

export function listTransfers(query: {
  box: TransferBox;
  page: number;
}): Promise<PatientsApiResult<TransferList>> {
  const params = new URLSearchParams();
  if (query.box !== 'all') params.set('box', query.box);
  if (query.page > 1) params.set('page', String(query.page));
  const text = params.toString();
  return patientsApi<TransferList>(text ? `${R.list}?${text}` : R.list);
}

export const getTransfer = (id: string): Promise<PatientsApiResult<TransferDetail>> =>
  patientsApi<TransferDetail>(`${R.list}/${encodeURIComponent(id)}`);

export const listDestinations = (): Promise<
  PatientsApiResult<{ items: Array<{ id: string; name: string }> }>
> => patientsApi<{ items: Array<{ id: string; name: string }> }>(R.branches);

export function sendTransfer(body: {
  toBranchId: string;
  note: string;
  lines: TransferLineInput[];
  idempotencyKey: string;
}): Promise<PatientsApiResult<TransferDetail>> {
  return patientsApi<TransferDetail>(R.list, {
    method: 'POST',
    body: {
      toBranchId: body.toBranchId,
      ...(body.note.trim() ? { note: body.note.trim() } : {}),
      lines: body.lines,
      idempotencyKey: body.idempotencyKey,
    },
  });
}

export const receiveTransfer = (
  id: string,
  lines: Array<{ lineId: string; quantityReceived: number }>,
): Promise<PatientsApiResult<TransferDetail>> =>
  patientsApi<TransferDetail>(`${R.list}/${encodeURIComponent(id)}/receive`, {
    method: 'POST',
    body: { lines },
  });

export const listNotices = (): Promise<PatientsApiResult<NoticeList>> =>
  patientsApi<NoticeList>(`${R.notices}?unread=true`);

export const markNoticeRead = (
  id: string,
): Promise<PatientsApiResult<{ id: string; read: boolean }>> =>
  patientsApi<{ id: string; read: boolean }>(`${R.notices}/${encodeURIComponent(id)}/read`, {
    method: 'POST',
    body: {},
  });
