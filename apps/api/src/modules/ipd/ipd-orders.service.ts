import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { testLookbackMs } from '../../database/open-admission';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import type { Prisma } from '../../generated/prisma';
import { AccessService } from '../access/access.service';
import { ActivityService } from '../activity/activity.service';
import { localDate } from '../opd-prices/local-date';
import { RADIOLOGY_AUDIT, RADIOLOGY_MODULE_CODE } from '../radiology-core/radiology.config';
import { RadiologyReportsService } from '../radiology-reports/radiology-reports.service';
import type { IpdActor } from './ipd-actor';
import {
  asDate,
  chargesOf,
  hospitalZone,
  liveCharges,
  lockAdmission,
  readAdmission,
  reversalOf,
  type AdmissionStay,
} from './ipd-bring-up-to-date';
import { branchDoctorWhere } from './ipd-doctors';
import { conflict, forbidden, invalid, notFound } from './ipd-errors';
import { assertDiscountsCovered, assertOpen, auditAdmission, moneyWrite } from './ipd-money.shared';
import { parseMove, parseOrderReason, parseRaise, type RaiseInput } from './ipd-order.rules';
import { OVER_STATUSES } from './ipd-occupancy';
import {
  IPD_AUDIT,
  IPD_MODULE,
  IPD_ORDER_LIMITS,
  IPD_PERMISSIONS as P,
  movedReason,
} from './ipd.config';

const ORDER_INCLUDE = {
  order: {
    select: {
      codeSnapshot: true,
      nameSnapshot: true,
      chargeItem: { select: { category: true } },
      radiologyStudy: {
        select: {
          id: true,
          status: true,
          reports: {
            where: { isCurrent: true },
            select: { id: true, views: { take: 1, select: { id: true } } },
          },
        },
      },
    },
  },
  doctor: { select: { printedName: true, user: { select: { displayName: true } } } },
  orderer: { select: { displayName: true } },
  doer: { select: { displayName: true } },
  canceller: { select: { displayName: true } },
  // the latest request to cancel it, if one was made
  cancelRequests: {
    orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
    take: 1,
    include: {
      requester: { select: { displayName: true } },
      decider: { select: { displayName: true } },
    },
  },
} satisfies Prisma.IpdOrderInclude;

type OrderRow = Prisma.IpdOrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

export type OrderStatusView =
  'WAITING' | 'IN_PROGRESS' | 'DONE' | 'REPORT_READY' | 'NOT_DONE' | 'CANCELLED';

/** Where an order stands: its own mark, or what the scan's work item says. */
function statusOf(row: OrderRow): OrderStatusView {
  if (row.status === 'CANCELLED' || row.status === 'NOT_DONE' || row.status === 'DONE') {
    return row.status;
  }
  const study = row.order.radiologyStudy?.status;
  if (study === 'IN_PROGRESS') return 'IN_PROGRESS';
  if (study === 'DONE') return 'DONE';
  return study === 'REPORTED' ? 'REPORT_READY' : 'WAITING';
}

const groupOf = (category: string) => (category === 'RADIOLOGY' ? 'SCAN' : 'LAB');
/** A scan that has been done: nobody cancels it, a discount is given instead. */
const isDoneScan = (row: OrderRow) =>
  groupOf(row.order.chargeItem.category) === 'SCAN' &&
  ['DONE', 'REPORT_READY'].includes(statusOf(row));
const requestView = (r: OrderRow['cancelRequests'][number] | undefined) =>
  r
    ? {
        status: r.status,
        reason: r.reason,
        by: r.requester.displayName,
        at: r.requestedAt,
        decidedBy: r.decider?.displayName ?? null,
        decidedAt: r.decidedAt,
        note: r.decisionNote,
      }
    : null;
/** How a waiting request ends when its order stops waiting: closed, or approved by who decided it. */
type Settle = { status: 'CLOSED' } | { status: 'APPROVED'; note: string | null };
const CLOSE: Settle = { status: 'CLOSED' };
const doctorName = (d: OrderRow['doctor']) => d.printedName ?? d.user.displayName;

/** What would make an order of this test a second one, or a second charge. */
export type ItemWarnings = {
  /** A standing order of this admission that still waits, or one raised today. */
  alreadyOrdered: boolean;
  /** Written in the billing tally of this admission and not taken back. */
  inTally: boolean;
  /** A scan paid at the counter and not yet done: refused until done or refunded. */
  paidScanBill: string | null;
  /** The same with part of the bill refunded: nobody knows whose money that was, so it is asked. */
  partRefundedScanBill: string | null;
  /** A test paid at the counter since the admission: nothing says whether it was done. */
  paidTestBill: string | null;
  /** Ordered at an outpatient visit and not yet billed: Move brings that one here instead. */
  waitingOpd: boolean;
};

/**
 * Tests and scans raised from the patient's file and charged to the admission (docs/ipd/orders-plan.md). Every
 * write locks the admission first; the order, its visit, its test row, the scan's work item and the charge are
 * written together, and the database checks each of them again.
 */
@Injectable()
export class IpdOrdersService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly activity: ActivityService,
    private readonly reports: RadiologyReportsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private can(code: string, actor: IpdActor, module: string = IPD_MODULE) {
    return this.access.can(code, actor.branchId, module);
  }

  private ownDoctor(tx: TenantTx, actor: IpdActor) {
    return tx.doctorProfile.findFirst({
      where: { tenantId: actor.tenantId, userId: actor.userId, active: true },
      select: { id: true },
    });
  }

  // ------------------------------------------------------------------------------------ reading

  /** The orders of one admission, with what the caller may do. Amounts only with ipd.charges.read. */
  async list(actor: IpdActor, admissionId: string) {
    const [money, raises, approves, desk, sheets] = await Promise.all([
      this.can(P.chargesRead, actor),
      this.can(P.ordersRaise, actor),
      this.can(P.discountsApprove, actor),
      this.can(P.chargesWrite, actor),
      this.can(P.sheetsRead, actor),
    ]);
    return this.tenantDb.withTenant(async (tx) => {
      const admission = await readAdmission(tx, actor, admissionId);
      this.activity.label(admission.ipNumber);
      const open = !(OVER_STATUSES as readonly string[]).includes(admission.status);
      const rows = await tx.ipdOrder.findMany({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, admissionId },
        include: ORDER_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: IPD_ORDER_LIMITS.listed,
      });
      const orders = rows.map((r) => {
        const status = statusOf(r);
        const scan = r.order.radiologyStudy;
        const report = scan?.reports[0];
        const doneScan = isDoneScan(r);
        // reception and Admin cancel a waiting order; only an Admin a test already marked done
        const canCancel =
          open &&
          ((status === 'WAITING' && (approves || desk)) ||
            (status === 'DONE' && !doneScan && approves));
        const asked = requestView(r.cancelRequests[0]);
        return {
          id: r.id,
          chargeItemId: r.chargeItemId,
          name: r.order.nameSnapshot,
          group: groupOf(r.order.chargeItem.category),
          orderedAt: r.createdAt,
          orderedBy: r.orderer.displayName,
          doctorName: doctorName(r.doctor),
          note: r.note,
          emergency: r.emergency,
          status,
          ...(money ? { pricePaise: r.pricePaise } : {}),
          done: r.doer ? { by: r.doer.displayName, at: r.doneAt } : null,
          cancelled: r.canceller
            ? { by: r.canceller.displayName, at: r.cancelledAt, reason: r.cancelReason ?? '' }
            : null,
          // a test with no work item is marked done here; a scan is done on the Radiology work list
          canMarkDone: open && raises && !scan && r.status === 'ORDERED',
          canCancel,
          // who orders does not cancel: they ask, and an Admin decides
          canAskCancel:
            open && raises && !canCancel && status === 'WAITING' && asked?.status !== 'REQUESTED',
          // said on the screen to who could otherwise cancel or ask
          doneScanNoCancel: open && doneScan && (raises || approves || desk),
          cancelRequest: asked,
          hasReport: sheets && Boolean(report),
          reportOpened: Boolean(report && report.views.length > 0),
        };
      });
      const base = { open, orders };
      if (!raises || !open) return { ...base, canRaise: false };
      const [doctors, own, waiting] = await Promise.all([
        tx.doctorProfile.findMany({
          where: branchDoctorWhere(actor),
          select: { id: true, printedName: true, user: { select: { displayName: true } } },
          orderBy: { code: 'asc' },
        }),
        this.ownDoctor(tx, actor),
        tx.investigationOrder.findMany({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            status: 'ORDERED',
            visit: { patientId: admission.patientId },
          },
          select: {
            id: true,
            nameSnapshot: true,
            createdAt: true,
            chargeItem: { select: { category: true } },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      ]);
      return {
        ...base,
        canRaise: true,
        doctors: doctors.map((d) => ({ id: d.id, name: doctorName(d) })),
        // an outside consultant orders no test: a staff doctor is chosen
        consultantId: admission.consultantId ?? '',
        myDoctorId: own?.id ?? null,
        /** Outpatient tests not yet billed, which may be moved to the admission. */
        waitingOpd: waiting.map((w) => ({
          orderId: w.id,
          name: w.nameSnapshot,
          group: groupOf(w.chargeItem.category),
          orderedAt: w.createdAt,
        })),
      };
    });
  }

  /** The tests and scans that may be ordered, for the Order window: its own list (the OPD search needs OPD rights). */
  async items(actor: IpdActor, admissionId: string) {
    const money = await this.can(P.chargesRead, actor);
    const now = this.clock.now();
    return this.tenantDb.withTenant(async (tx) => {
      const admission = await readAdmission(tx, actor, admissionId);
      this.activity.label(admission.ipNumber);
      const rows = await tx.chargeItem.findMany({
        where: { tenantId: actor.tenantId, kind: 'INVESTIGATION', active: true },
        select: { id: true, code: true, name: true, category: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      const ids = rows.map((r) => r.id);
      const [prices, warnings] = await Promise.all([
        this.pricesNow(tx, actor, ids, now),
        this.warningsFor(tx, actor, admission, ids, now),
      ]);
      return {
        // an item with no price in force cannot be ordered
        items: rows.flatMap((r) => {
          const price = prices.get(r.id);
          if (price === undefined) return [];
          return [
            {
              id: r.id,
              code: r.code,
              name: r.name,
              group: groupOf(r.category),
              ...(money ? { pricePaise: price } : {}),
              ...warnings.get(r.id)!,
            },
          ];
        }),
      };
    });
  }

  /** The report of one order of this admission. Starts from the order, never from a patient or visit number. */
  async report(actor: IpdActor, admissionId: string, orderId: string) {
    if (!(await this.can(P.sheetsRead, actor))) return forbidden('SHEETS_NEEDED');
    const reportId = await this.tenantDb.withTenant(async (tx) => {
      const row = await tx.ipdOrder.findFirst({
        where: { id: orderId, admissionId, tenantId: actor.tenantId, branchId: actor.branchId },
        select: {
          admission: { select: { ipNumber: true } },
          order: {
            select: {
              radiologyStudy: {
                select: { reports: { where: { isCurrent: true }, select: { id: true } } },
              },
            },
          },
        },
      });
      const report = row?.order.radiologyStudy?.reports[0];
      if (!row || !report) return notFound();
      this.activity.label(row.admission.ipNumber);
      return report.id;
    });
    return this.reports.open(actor, reportId, { anyDoctor: true });
  }

  // ------------------------------------------------------------------------------------ raising

  async raise(actor: IpdActor, admissionId: string, body: unknown) {
    const input = parseRaise(body);
    return this.write(actor, admissionId, input, null);
  }

  /** Closes a waiting outpatient test as moved and raises a fresh order for it on the admission. */
  async move(actor: IpdActor, admissionId: string, body: unknown) {
    const input = parseMove(body);
    return this.write(actor, admissionId, { ...input, items: [] }, input.orderId);
  }

  private async write(
    actor: IpdActor,
    admissionId: string,
    input: RaiseInput,
    moveFrom: string | null,
  ) {
    const now = this.clock.now();
    const radiologyOn = await this.access.moduleEnabled(actor.branchId, RADIOLOGY_MODULE_CODE);
    return moneyWrite(this.tenantDb, async (tx) => {
      const admission = await lockAdmission(tx, actor, admissionId, now);
      this.activity.label(admission.ipNumber);
      let items = input.items;
      let source: { id: string; chargeItemId: string } | null = null;
      if (moveFrom) {
        source = await tx.investigationOrder.findFirst({
          where: {
            id: moveFrom,
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            visit: { patientId: admission.patientId },
          },
          select: { id: true, chargeItemId: true },
        });
        if (!source) return notFound();
        items = [source.chargeItemId];
      }
      const again = await tx.ipdOrder.findMany({
        where: { tenantId: actor.tenantId, idempotencyKey: input.idempotencyKey },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      if (again.length > 0) {
        const same =
          again.length === items.length &&
          again.every(
            (o) =>
              o.admissionId === admissionId &&
              items.includes(o.chargeItemId) &&
              o.doctorId === input.doctorId &&
              o.emergency === input.emergency &&
              o.note === input.note,
          );
        return same ? { ids: again.map((o) => o.id) } : conflict('REQUEST_KEY_REUSED');
      }
      assertOpen(admission);
      const doctor = await tx.doctorProfile.findFirst({
        where: { ...branchDoctorWhere(actor), id: input.doctorId },
        select: { id: true },
      });
      if (!doctor) return invalid('doctorId', 'DOCTOR_NOT_HERE');
      // money without the doctor's own tap: the note of the written order says where it came from
      if (!input.note && (await this.ownDoctor(tx, actor))?.id !== doctor.id) {
        return invalid('note', 'REQUIRED');
      }
      const found = await tx.chargeItem.findMany({
        where: {
          tenantId: actor.tenantId,
          id: { in: items },
          kind: 'INVESTIGATION',
          active: true,
        },
        select: {
          id: true,
          code: true,
          name: true,
          category: true,
          modality: true,
          radiologyProfile: { select: { contrastPossible: true } },
        },
      });
      if (found.length !== items.length) return invalid('items', 'ITEM_UNKNOWN');
      const prices = await this.pricesNow(tx, actor, items, now);
      if (items.some((id) => !prices.has(id))) return conflict('NO_PRICE');
      await this.refuseDoubles(tx, actor, admission, items, input.confirm, now, source?.id);

      const today = asDate(localDate(now, await hospitalZone(tx, actor.tenantId)));
      const scope = { tenantId: actor.tenantId, branchId: actor.branchId };
      if (source) {
        const moved = await tx.investigationOrder.updateMany({
          where: { id: source.id, tenantId: actor.tenantId, status: 'ORDERED' },
          data: {
            status: 'NOT_TAKEN',
            notTakenReason: movedReason(admission.ipNumber),
            resolvedBy: actor.userId,
            resolvedAt: now,
          },
        });
        if (moved.count !== 1) return conflict('OPD_ORDER_NOT_WAITING');
      }
      // the same shape as a scan order raised at the reception: finished, no token, never billed
      const visit = await tx.opdVisit.create({
        data: {
          ...scope,
          patientId: admission.patientId,
          doctorProfileId: doctor.id,
          visitType: 'SCAN_ORDER',
          visitDate: today,
          status: 'COMPLETED',
          completedAt: now,
          createdBy: actor.userId,
        },
      });
      const ids: string[] = [];
      for (const item of items.map((id) => found.find((f) => f.id === id)!)) {
        const pricePaise = prices.get(item.id)!;
        const test = await tx.investigationOrder.create({
          data: {
            ...scope,
            visitId: visit.id,
            doctorProfileId: doctor.id,
            chargeItemId: item.id,
            codeSnapshot: item.code,
            nameSnapshot: item.name,
            status: 'ON_ADMISSION',
            orderedBy: actor.userId,
          },
        });
        const order = await tx.ipdOrder.create({
          data: {
            ...scope,
            admissionId,
            visitId: visit.id,
            orderId: test.id,
            chargeItemId: item.id,
            doctorId: doctor.id,
            note: input.note,
            emergency: input.emergency,
            pricePaise,
            orderedBy: actor.userId,
            createdAt: now,
            idempotencyKey: input.idempotencyKey,
          },
        });
        ids.push(order.id);
        // with Radiology off at the branch a scan behaves like a lab test
        if (radiologyOn && item.category === 'RADIOLOGY') {
          const study = await tx.radiologyStudy.create({
            data: {
              ...scope,
              visitId: visit.id,
              patientId: admission.patientId,
              orderId: test.id,
              chargeItemId: item.id,
              codeSnapshot: item.code,
              nameSnapshot: item.name,
              modality: item.modality,
              contrastPossible: item.radiologyProfile?.contrastPossible ?? false,
              emergency: input.emergency,
              createdAt: now,
            },
          });
          await tx.auditLog.create({
            data: {
              tenantId: actor.tenantId,
              actorUserId: actor.userId,
              branchId: actor.branchId,
              action: RADIOLOGY_AUDIT.studyCreate,
              entityType: 'radiology_study',
              entityId: study.id,
              metadata: { visitId: visit.id },
            },
          });
        }
        if (pricePaise > 0) {
          await tx.ipdCharge.create({
            data: {
              ...scope,
              admissionId,
              entryType: 'CHARGE',
              kind: 'INVESTIGATION',
              source: 'ORDER',
              chargeDate: today,
              quantity: 1,
              unitPricePaise: pricePaise,
              amountPaise: pricePaise,
              descriptionSnapshot: item.name,
              ipdOrderId: order.id,
              // a client key never holds '#'
              idempotencyKey: `order#${order.id}`,
              createdBy: actor.userId,
              createdAt: now,
            },
          });
        }
      }
      // how many, never which
      await auditAdmission(
        tx,
        actor,
        moveFrom ? IPD_AUDIT.orderMove : IPD_AUDIT.orderCreate,
        admission,
        { orders: ids.length },
      );
      return { ids };
    });
  }

  private async pricesNow(tx: TenantTx, actor: IpdActor, ids: string[], now: Date) {
    const rows = await tx.chargeItemPrice.findMany({
      where: { tenantId: actor.tenantId, chargeItemId: { in: ids }, effectiveFrom: { lte: now } },
      orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }],
      select: { chargeItemId: true, amountPaise: true },
    });
    // the latest wins
    return new Map(rows.map((r) => [r.chargeItemId, r.amountPaise]));
  }

  /** What is already there for each item. Read under the admission lock when it decides a write. */
  private async warningsFor(
    tx: TenantTx,
    actor: IpdActor,
    admission: AdmissionStay,
    ids: string[],
    now: Date,
    /** The outpatient row being moved here: it is not a second one. */
    moving?: string,
  ): Promise<Map<string, ItemWarnings>> {
    const zone = await hospitalZone(tx, actor.tenantId);
    const today = localDate(now, zone);
    const admitted = admission.correctedAdmittedAt ?? admission.admittedAt;
    const [orders, tally, paid, waitingAtOpd] = await Promise.all([
      tx.ipdOrder.findMany({
        where: {
          tenantId: actor.tenantId,
          admissionId: admission.id,
          chargeItemId: { in: ids },
          status: { in: ['ORDERED', 'DONE'] },
        },
        select: {
          chargeItemId: true,
          status: true,
          createdAt: true,
          order: { select: { radiologyStudy: { select: { status: true } } } },
        },
      }),
      tx.ipdTallyEntry.findMany({
        where: {
          tenantId: actor.tenantId,
          admissionId: admission.id,
          chargeItemId: { in: ids },
          reversesId: null,
          // not taken back, or signed and its take back still waits for a signature (the charge stands)
          OR: [
            { reversal: { is: null } },
            { signatures: { some: {} }, reversal: { is: { signatures: { none: {} } } } },
          ],
        },
        select: { chargeItemId: true },
      }),
      tx.investigationOrder.findMany({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          chargeItemId: { in: ids },
          status: 'BILLED',
          visit: { patientId: admission.patientId },
        },
        select: {
          chargeItemId: true,
          radiologyStudy: { select: { status: true } },
          billLine: {
            select: {
              bill: {
                select: {
                  billNumber: true,
                  createdAt: true,
                  totalPaise: true,
                  refundedPaise: true,
                },
              },
            },
          },
        },
      }),
      tx.investigationOrder.findMany({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          chargeItemId: { in: ids },
          status: 'ORDERED',
          visit: { patientId: admission.patientId },
          ...(moving ? { id: { not: moving } } : {}),
        },
        select: { chargeItemId: true },
      }),
    ]);
    const out = new Map<string, ItemWarnings>(
      ids.map((id) => [
        id,
        {
          alreadyOrdered: false,
          inTally: false,
          paidScanBill: null,
          partRefundedScanBill: null,
          paidTestBill: null,
          waitingOpd: false,
        },
      ]),
    );
    for (const w of waitingAtOpd) out.get(w.chargeItemId)!.waitingOpd = true;
    for (const o of orders) {
      const study = o.order.radiologyStudy?.status;
      const waiting =
        o.status === 'ORDERED' && (!study || study === 'BILLED' || study === 'IN_PROGRESS');
      if (waiting || localDate(o.createdAt, zone) === today) {
        out.get(o.chargeItemId)!.alreadyOrdered = true;
      }
    }
    for (const t of tally) out.get(t.chargeItemId!)!.inTally = true;
    // the hospital's look-back days before the admission: the bill of the visit that led to it
    const since = new Date(admitted.getTime() - (await testLookbackMs(tx, actor.tenantId)));
    for (const p of paid) {
      const bill = p.billLine?.bill;
      if (!bill) continue;
      // money all given back: nothing is paid for this test any more
      if (bill.totalPaise > 0 && bill.refundedPaise >= bill.totalPaise) continue;
      const study = p.radiologyStudy?.status;
      if (study === 'BILLED' || study === 'IN_PROGRESS') {
        const warning = bill.refundedPaise > 0 ? 'partRefundedScanBill' : 'paidScanBill';
        out.get(p.chargeItemId)![warning] = bill.billNumber;
      } else if (!study && bill.createdAt >= since) {
        out.get(p.chargeItemId)!.paidTestBill = bill.billNumber;
      }
    }
    return out;
  }

  /** A second order, or a second charge, of the same test: refused, or asked to be confirmed. */
  private async refuseDoubles(
    tx: TenantTx,
    actor: IpdActor,
    admission: AdmissionStay,
    items: string[],
    confirmed: boolean,
    now: Date,
    moving?: string,
  ): Promise<void> {
    const warned = await this.warningsFor(tx, actor, admission, items, now, moving);
    const found = [...warned.values()];
    if (found.some((w) => w.paidScanBill)) conflict('SCAN_PAID_AT_COUNTER');
    if (confirmed) return;
    if (found.some((w) => w.partRefundedScanBill)) conflict('SCAN_PART_REFUNDED');
    if (found.some((w) => w.alreadyOrdered)) conflict('ALREADY_ORDERED');
    if (found.some((w) => w.inTally)) conflict('IN_TALLY');
    if (found.some((w) => w.paidTestBill)) conflict('PAID_AT_COUNTER');
    if (found.some((w) => w.waitingOpd)) conflict('WAITING_AT_OPD');
  }

  // ------------------------------------------------------------------------ done, cancel, not done

  private async orderOf(tx: TenantTx, actor: IpdActor, where: Prisma.IpdOrderWhereInput) {
    const row = await tx.ipdOrder.findFirst({
      where: { ...where, tenantId: actor.tenantId, branchId: actor.branchId },
      include: {
        order: {
          select: {
            chargeItem: { select: { category: true } },
            radiologyStudy: { select: { id: true, status: true } },
          },
        },
      },
    });
    return row ?? notFound();
  }

  /** The order with its admission locked, read again under the lock. */
  async lockedOrder(tx: TenantTx, actor: IpdActor, id: string, now: Date) {
    const found = await this.orderOf(tx, actor, { id });
    const admission = await lockAdmission(tx, actor, found.admissionId, now);
    this.activity.label(admission.ipNumber);
    return { order: await this.orderOf(tx, actor, { id }), admission };
  }

  /** A lab test (or a scan with no work item) is done when someone says so. */
  async markDone(actor: IpdActor, id: string) {
    const now = this.clock.now();
    return moneyWrite(this.tenantDb, async (tx) => {
      const { order, admission } = await this.lockedOrder(tx, actor, id, now);
      if (order.status === 'DONE') return { id };
      if (order.order.radiologyStudy) return conflict('DONE_ON_WORK_LIST');
      if (order.status !== 'ORDERED') return conflict('ORDER_CLOSED');
      assertOpen(admission);
      await tx.ipdOrder.update({
        where: { id },
        data: { status: 'DONE', doneBy: actor.userId, doneAt: now },
      });
      await this.settle(tx, actor, id, CLOSE, now);
      await auditAdmission(tx, actor, IPD_AUDIT.orderDone, admission);
      return { id };
    });
  }

  /** Cancel an order and take its charge off. Never deleted: who and why stay on it. */
  async cancel(actor: IpdActor, id: string, body: unknown) {
    const { reason } = parseOrderReason(body);
    const now = this.clock.now();
    // the route lets in reception (charges) and Admin; a test marked done needs the second
    const approves = await this.can(P.discountsApprove, actor);
    return moneyWrite(this.tenantDb, async (tx) => {
      const { order, admission } = await this.lockedOrder(tx, actor, id, now);
      if (order.status === 'CANCELLED') {
        return order.cancelledBy === actor.userId && order.cancelReason === reason
          ? { id }
          : conflict('ORDER_CLOSED');
      }
      await this.cancelLocked(tx, actor, { order, admission }, reason, now, { approves });
      await auditAdmission(tx, actor, IPD_AUDIT.orderCancellation, admission);
      return { id };
    });
  }

  /**
   * Approve a request to cancel: the very cancel an Admin does in one step, at this moment, with the request
   * marked approved. The caller holds the admission lock and has checked the request and the right.
   */
  async cancelOnApproval(
    tx: TenantTx,
    actor: IpdActor,
    request: { ipdOrderId: string; reason: string },
    note: string | null,
    now: Date,
  ): Promise<{ ipNumber: string; id: string }> {
    const found = await this.lockedOrder(tx, actor, request.ipdOrderId, now);
    await this.cancelLocked(tx, actor, found, request.reason, now, {
      approves: true,
      settle: { status: 'APPROVED', note },
    });
    await auditAdmission(tx, actor, IPD_AUDIT.orderCancellation, found.admission);
    return found.admission;
  }

  /**
   * What stops a cancel today, said the same way whether it is done in one step, asked for or approved. Returns
   * the work item and the charge a cancel would take off.
   */
  async assertOrderCancellable(
    tx: TenantTx,
    actor: IpdActor,
    { order, admission }: Awaited<ReturnType<IpdOrdersService['lockedOrder']>>,
    approves: boolean,
  ) {
    if (order.status === 'CANCELLED' || order.status === 'NOT_DONE') {
      return conflict('ORDER_CLOSED');
    }
    const study = order.order.radiologyStudy;
    if (study?.status === 'IN_PROGRESS') return conflict('SCAN_STARTED');
    if (study && study.status !== 'BILLED') return conflict('SCAN_DONE');
    if (order.status === 'DONE') {
      // a scan done with no work item (Radiology off at the branch) is done all the same
      if (order.order.chargeItem.category === 'RADIOLOGY') return conflict('SCAN_DONE');
      if (!approves) return forbidden('CANCEL_NEEDS_ADMIN');
    }
    assertOpen(admission);
    const totals = await assertDiscountsCovered(tx, actor.tenantId, order.admissionId);
    const charge = await this.liveCharge(tx, actor, order);
    if (charge && totals.charges - charge.amountPaise < totals.discounts) {
      return conflict('DISCOUNT_ABOVE_CHARGES');
    }
    return { study, charge };
  }

  private async cancelLocked(
    tx: TenantTx,
    actor: IpdActor,
    found: Awaited<ReturnType<IpdOrdersService['lockedOrder']>>,
    reason: string,
    now: Date,
    options: { approves: boolean; settle?: Settle },
  ): Promise<void> {
    const { order } = found;
    const { study, charge } = await this.assertOrderCancellable(tx, actor, found, options.approves);
    if (study) {
      // one conditional update: a Start at the same moment cannot also win
      const moved = await tx.radiologyStudy.updateMany({
        where: { id: study.id, tenantId: actor.tenantId, status: 'BILLED' },
        data: { status: 'NOT_DONE' },
      });
      if (moved.count !== 1) return conflict('SCAN_STARTED');
    }
    await this.close(tx, actor, order.id, 'CANCELLED', reason, charge, now);
    await this.settle(tx, actor, order.id, options.settle ?? CLOSE, now);
  }

  /**
   * The request still waiting on an order that stops waiting. After the work item, never before: a scan finishing
   * closes it in that order too. Writes the decision columns only (a column grant).
   */
  private async settle(
    tx: TenantTx,
    actor: IpdActor,
    orderId: string,
    settle: Settle,
    now: Date,
  ): Promise<void> {
    const moved = await tx.ipdCancelRequest.updateMany({
      where: {
        tenantId: actor.tenantId,
        ipdOrderId: orderId,
        status: 'REQUESTED',
        // who asked never approves; closing their own is no decision
        ...(settle.status === 'APPROVED' ? { requestedBy: { not: actor.userId } } : {}),
      },
      data: {
        status: settle.status,
        decidedBy: actor.userId,
        decidedAt: now,
        ...(settle.status === 'APPROVED' ? { decisionNote: settle.note } : {}),
      },
    });
    if (settle.status === 'APPROVED' && moved.count !== 1) conflict('ALREADY_DECIDED');
  }

  /**
   * The technician could not do a waiting or started scan: it leaves the work list and its charge is taken off.
   * Not refused when the discounts then stand above the charges (an Admin puts that right).
   */
  async notDone(actor: IpdActor, studyId: string, body: unknown) {
    const { reason } = parseOrderReason(body);
    const now = this.clock.now();
    return moneyWrite(this.tenantDb, async (tx) => {
      const study = await tx.radiologyStudy.findFirst({
        where: {
          id: studyId,
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          billId: null,
        },
        select: { id: true, orderId: true },
      });
      if (!study) return notFound();
      const found = await this.orderOf(tx, actor, { orderId: study.orderId });
      const { order, admission } = await this.lockedOrder(tx, actor, found.id, now);
      if (order.status === 'NOT_DONE') {
        return order.cancelledBy === actor.userId && order.cancelReason === reason
          ? { id: order.id }
          : conflict('ORDER_CLOSED');
      }
      if (order.status !== 'ORDERED') return conflict('ORDER_CLOSED');
      assertOpen(admission);
      const charge = await this.liveCharge(tx, actor, order);
      const moved = await tx.radiologyStudy.updateMany({
        where: {
          id: study.id,
          tenantId: actor.tenantId,
          status: { in: ['BILLED', 'IN_PROGRESS'] },
        },
        data: { status: 'NOT_DONE' },
      });
      if (moved.count !== 1) return conflict('SCAN_DONE');
      await this.close(tx, actor, order.id, 'NOT_DONE', reason, charge, now);
      await this.settle(tx, actor, order.id, CLOSE, now);
      await auditAdmission(tx, actor, IPD_AUDIT.scanNotDone, admission);
      return { id: order.id };
    });
  }

  private async liveCharge(
    tx: TenantTx,
    actor: IpdActor,
    order: { id: string; admissionId: string },
  ) {
    const charges = await chargesOf(tx, actor.tenantId, order.admissionId);
    return liveCharges(charges).find((c) => c.ipdOrderId === order.id);
  }

  private async close(
    tx: TenantTx,
    actor: IpdActor,
    id: string,
    status: 'CANCELLED' | 'NOT_DONE',
    reason: string,
    charge: Awaited<ReturnType<IpdOrdersService['liveCharge']>>,
    now: Date,
  ) {
    await tx.ipdOrder.update({
      where: { id },
      data: { status, cancelledBy: actor.userId, cancelledAt: now, cancelReason: reason },
    });
    if (charge) {
      await tx.ipdCharge.create({
        data: {
          ...reversalOf(charge, actor, now),
          ipdOrderId: id,
          reason,
          idempotencyKey: `order-back#${id}`,
        },
      });
    }
  }
}
