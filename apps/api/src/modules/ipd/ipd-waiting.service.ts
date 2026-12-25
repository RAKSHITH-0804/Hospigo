/**
 * What waits for an Admin in Inpatient (docs/ipd/approvals-plan.md, step 1). The bell and both dashboards take
 * their numbers from here, so they always agree. Each number is of the active branch only, goes only to a person
 * who may act on it, and leaves out the person's own requests.
 */
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import type { IpdActor } from './ipd-actor';
import { branchDoctorWhere } from './ipd-doctors';
import { hospitalZone } from './ipd-bring-up-to-date';
import { OVER_STATUSES } from './ipd-occupancy';
import { priceBook } from './ipd-tally-prices';
import { IPD_MODULE, IPD_PERMISSIONS } from './ipd.config';

export type WaitingKind = 'refunds' | 'cancellations' | 'discounts' | 'visitFees';

/**
 * Who may act on each kind: only they are given its number. A cancellation of an order is decided with the
 * discounts right, so "cancellations" counts it for who holds that (see `cancellationScope`).
 */
export const WAITING_PERMISSION: Readonly<Record<WaitingKind, string>> = {
  refunds: IPD_PERMISSIONS.refundsApprove,
  cancellations: IPD_PERMISSIONS.setupWrite,
  discounts: IPD_PERMISSIONS.discountsApprove,
  visitFees: IPD_PERMISSIONS.setupWrite,
};
const KINDS = Object.keys(WAITING_PERMISSION) as WaitingKind[];

/** How many admissions the dashboard links to; the number beside them is the whole count. */
const LINKED = 5;

export type IpdWaiting = {
  /** Deposit refunds that another person asked for. */
  refundsToApprove?: number;
  /** Admissions that another person asked to have cancelled. */
  cancellationsToApprove?: number;
  /** Admissions whose discounts are more than their charges: every money action on them is refused. */
  discountsAboveCharges?: number;
  /** The first of those admissions, to open and put right. */
  discountAdmissions?: { id: string; ipNumber: string }[];
  /** Waiting visits whose doctor has no visit fee: they cannot be signed. */
  visitsWithoutFee?: number;
};

@Injectable()
export class IpdWaitingService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The numbers of the kinds this person may act on, out of those asked for. */
  async counts(actor: IpdActor, kinds: readonly WaitingKind[] = KINDS): Promise<IpdWaiting> {
    const can = (code: string) => this.access.can(code, actor.branchId, IPD_MODULE);
    const may = await Promise.all(kinds.map((kind) => can(WAITING_PERMISSION[kind])));
    // requests about orders are counted for who decides those
    const orders = kinds.includes('cancellations') && (await can(IPD_PERMISSIONS.discountsApprove));
    const admissions = may[kinds.indexOf('cancellations')] ?? false;
    const allowed = kinds.filter((kind, i) => may[i] || (kind === 'cancellations' && orders));
    if (allowed.length === 0) return {};
    // the IP numbers go only to a person who may open an admission
    const linked =
      allowed.includes('discounts') &&
      (await this.access.can(IPD_PERMISSIONS.admissionsRead, actor.branchId, IPD_MODULE));
    return this.tenantDb.withTenant(async (tx) => ({
      ...(allowed.includes('refunds') ? { refundsToApprove: await refunds(tx, actor) } : {}),
      ...(allowed.includes('cancellations')
        ? { cancellationsToApprove: await cancellations(tx, actor, { admissions, orders }) }
        : {}),
      ...(allowed.includes('discounts') ? await discountsAbove(tx, actor, linked) : {}),
      ...(allowed.includes('visitFees')
        ? { visitsWithoutFee: await visitsWithoutFee(tx, actor, this.clock.now()) }
        : {}),
    }));
  }
}

/** The caller's own requests are left out: someone else decides them. */
const refunds = (tx: TenantTx, actor: IpdActor) =>
  tx.refundRequest.count({
    where: {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      admissionId: { not: null },
      status: 'REQUESTED',
      requestedBy: { not: actor.userId },
    },
  });

/** As for refunds: not the caller's own. A decided or closed request is not waiting. */
const cancellations = (
  tx: TenantTx,
  actor: IpdActor,
  may: { admissions: boolean; orders: boolean },
) =>
  tx.ipdCancelRequest.count({
    where: {
      ...(may.admissions && may.orders ? {} : { ipdOrderId: may.orders ? { not: null } : null }),
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      status: 'REQUESTED',
      requestedBy: { not: actor.userId },
    },
  });

/** Entries of one kind less the entries that take them back, by admission (a reversal is the whole amount). */
function standing(
  rows: readonly {
    admissionId: string;
    entryType: string;
    _sum: { amountPaise: number | null };
  }[],
): Map<string, number> {
  const net = new Map<string, number>();
  for (const r of rows) {
    const amount = r._sum.amountPaise ?? 0;
    net.set(
      r.admissionId,
      (net.get(r.admissionId) ?? 0) + (r.entryType === 'REVERSAL' ? -amount : amount),
    );
  }
  return net;
}

async function discountsAbove(tx: TenantTx, actor: IpdActor, withLinks: boolean) {
  const given = await tx.ipdDiscount.groupBy({
    by: ['admissionId', 'entryType'],
    where: {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      admission: { status: { not: 'CANCELLED' } },
    },
    _sum: { amountPaise: true },
  });
  const discounts = standing(given);
  const discounted = [...discounts].filter(([, amount]) => amount > 0).map(([id]) => id);
  const none = withLinks ? { discountAdmissions: [] } : {};
  if (discounted.length === 0) return { discountsAboveCharges: 0, ...none };
  const posted = await tx.ipdCharge.groupBy({
    by: ['admissionId', 'entryType'],
    where: { tenantId: actor.tenantId, admissionId: { in: discounted } },
    _sum: { amountPaise: true },
  });
  const charges = standing(posted);
  const above = discounted.filter((id) => discounts.get(id)! > (charges.get(id) ?? 0));
  if (!withLinks) return { discountsAboveCharges: above.length };
  const linked = await tx.ipdAdmission.findMany({
    where: { tenantId: actor.tenantId, branchId: actor.branchId, id: { in: above } },
    select: { id: true, ipNumber: true },
    orderBy: { ipNumber: 'asc' },
    take: LINKED,
  });
  return { discountsAboveCharges: above.length, discountAdmissions: linked };
}

/** Asked the way signing asks (priceBook), so "cannot be signed" means the same here and there. */
async function visitsWithoutFee(tx: TenantTx, actor: IpdActor, now: Date): Promise<number> {
  const waiting = await tx.ipdTallyEntry.findMany({
    where: {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      kind: 'VISIT',
      // the doctors IPD setup can set a fee for, so the number can always be cleared there
      OR: [
        { doctor: { is: branchDoctorWhere(actor) } },
        { visitingDoctor: { is: { active: true } } },
      ],
      // neither a take back nor an entry already taken back
      reversesId: null,
      reversal: { is: null },
      signatures: { none: {} },
      // a discharged or cancelled admission takes no signature
      admission: { status: { notIn: [...OVER_STATUSES] } },
    },
    select: {
      id: true,
      kind: true,
      doctorProfileId: true,
      visitingDoctorId: true,
      chargeItemId: true,
      tallyDate: true,
      quantity: true,
    },
  });
  if (waiting.length === 0) return 0;
  const price = await priceBook(tx, actor, waiting, await hospitalZone(tx, actor.tenantId), now);
  return waiting.filter((e) => price(e) <= 0).reduce((total, e) => total + e.quantity, 0);
}
