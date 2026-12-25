import type { RefundFilter } from '@/components/opd/refund-requests-list';
import { opdWebConfig } from '@/config/opd';
import type { SessionResult } from '@/lib/auth/session';
import { API_OPD_REFUND_REQUESTS } from '@/lib/opd/server';
import type { RefundListResponse } from '@/lib/opd/tests-types';
import { fetchStaffOnServer } from '@/lib/patients/server';

export type RefundSearchParams = Record<string, string | string[] | undefined>;

const FILTER_IDS: readonly RefundFilter[] = ['REQUESTED', 'APPROVED', 'REJECTED', 'ALL'];

/** The query string of an address as it came in ('' when there is none). */
export function queryString(query: RefundSearchParams): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    for (const one of Array.isArray(value) ? value : [value]) {
      if (one !== undefined) params.append(name, one);
    }
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

/** The OPD refund requests the address asks for. The API decides what may be seen. */
export async function fetchOpdRefunds(session: SessionResult, query: RefundSearchParams) {
  const canDecide = (session.permissions ?? []).includes('opd.refunds.approve');
  const all = query.branch === 'ALL' && session.canSwitchBranch === true;
  // Approvers start on the open requests; everyone else on all of them.
  const rawFilter = typeof query.status === 'string' ? query.status : undefined;
  const filter: RefundFilter = FILTER_IDS.includes(rawFilter as RefundFilter)
    ? (rawFilter as RefundFilter)
    : canDecide
      ? 'REQUESTED'
      : 'ALL';
  const rawPage = Number(
    Array.isArray(query[opdWebConfig.refundsPageParam])
      ? undefined
      : query[opdWebConfig.refundsPageParam],
  );
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const result = await fetchStaffOnServer<RefundListResponse>(API_OPD_REFUND_REQUESTS, {
    ...(filter === 'ALL' ? {} : { status: filter }),
    ...(all ? { branch: 'ALL' } : {}),
    page,
    pageSize: opdWebConfig.refundsPageSize,
  });
  return { result, filter, all, canDecide };
}

export type LoadedOpdRefunds = Awaited<ReturnType<typeof fetchOpdRefunds>>;
