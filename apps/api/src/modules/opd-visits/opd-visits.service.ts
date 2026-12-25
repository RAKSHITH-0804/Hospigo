import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';
import { ageParts, type AgeParts } from '../../common/age';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { NumberSeriesService } from '../numbering/number-series.service';
import { TokenCounterService } from '../numbering/token-counter.service';
import { pickDoctorFee, resolveDoctorFee } from '../opd-masters/doctor-fee';
import { DoctorAvailabilityService } from '../opd-masters/doctor-availability.service';
import { OPD_SETTINGS_DEFAULTS } from '../opd-masters/opd-settings.defaults';
import { zonedParts } from '../patients/uhid.util';
import { opdError, OpdErrorCode } from './opd-visit.errors';
import { allocateBillingNumber, planPayments, type PaymentPlanLine } from './billing-helpers';
import { OPD_AUDIT, OPD_VISITS_CONFIG as C } from './opd-visits.config';
import {
  followUpFreeUntil,
  PATIENT_OVERVIEW_LIMITS,
  type OverviewBill,
  type OverviewVisit,
  type PatientOverview,
} from './patient-overview';

export type Actor = { tenantId: string; userId: string; branchId: string };

export type CreateVisitInput = {
  patientId: string;
  doctorProfileId: string;
  visitType: 'NEW' | 'FOLLOW_UP';
  idempotencyKey: string;
  paymentModeCode?: string;
  referenceNo?: string;
  /** Split payment: one line per mode; replaces paymentModeCode / referenceNo. */
  payments?: Array<{ paymentModeCode: string; amountPaise: number; referenceNo?: string }>;
  expectedTotalPaise?: number;
  receptionSymptoms?: string;
};

export type PreviewInput = Pick<CreateVisitInput, 'patientId' | 'doctorProfileId' | 'visitType'>;

/** What a bill carries when it is shown (lines, receipts, payments). Shared with the 6a services. */
export const BILL_INCLUDE = {
  lines: { orderBy: { lineNo: 'asc' } },
  // who saved the bill (printed as "Billed by": name and role)
  creator: {
    select: {
      displayName: true,
      roleAssignments: { where: { isActive: true }, select: { role: { select: { name: true } } } },
    },
  },
  receipts: { orderBy: { createdAt: 'asc' } },
  payments: {
    orderBy: { paidAt: 'asc' },
    include: {
      paymentMode: { select: { code: true, name: true } },
      receipt: { select: { receiptNumber: true } },
    },
  },
} satisfies Prisma.BillInclude;

const VISIT_INCLUDE = {
  patient: {
    select: {
      id: true,
      uhid: true,
      name: true,
      gender: true,
      dateOfBirth: true,
      dobIsEstimated: true,
    },
  },
  doctor: { select: { id: true, code: true, user: { select: { displayName: true } } } },
  branch: { select: { id: true, name: true } },
  creator: { select: { displayName: true } },
  bills: { include: BILL_INCLUDE },
  ipdOrders: { take: 1, select: { admission: { select: { ipNumber: true } } } },
} satisfies Prisma.OpdVisitInclude;

type VisitRow = Prisma.OpdVisitGetPayload<{ include: typeof VISIT_INCLUDE }>;

export type BillView = {
  id: string;
  billNumber: string;
  billType: string;
  billDate: string;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  paymentStatus: string;
  /** The person who saved the bill and their role, for the "Billed by" line. */
  billedBy: string;
  lines?: Array<{
    lineNo: number;
    kind: string;
    code: string;
    description: string;
    quantity: number;
    unitPricePaise: number;
    taxPaise: number;
    lineTotalPaise: number;
    pricingNote: string | null;
  }>;
  /** One entry per receipt (a split payment is ONE receipt with several payments). */
  receipts?: Array<{ receiptNumber: string; totalPaise: number; issuedAt: string }>;
  payments?: Array<{
    id: string;
    receiptNumber: string;
    amountPaise: number;
    paymentMode: { code: string; name: string };
    referenceNo: string | null;
    paidAt: string;
  }>;
};

export type VisitView = {
  id: string;
  status: string;
  visitType: string;
  visitDate: string;
  branch: { id: string; name: string };
  /** Age is counted to the visit date (the printed bill shows it). */
  patient: {
    id: string;
    uhid: string;
    name: string;
    gender: string | null;
    dobIsEstimated: boolean;
    ageYears: number | null;
    age: AgeParts | null;
  };
  /** Null only for a reception scan order of a walk-in (visitType SCAN_ORDER). */
  doctor: { id: string; code: string; name: string } | null;
  previousVisitId: string | null;
  /** Set only on the visit of an inpatient order. */
  inpatientIpNumber?: string;
  token: { date: string; no: number; label: string } | null;
  queuedAt: string | null;
  createdAt: string;
  /** What the patient told reception (Step 2.1a); editable until the doctor starts. */
  receptionSymptoms: string | null;
  /** The receptionist who billed the visit (printed on the receipt and the patient card). */
  createdByName: string;
  /** The hospital's setting: print the patient card after payment (only on the single visit read). */
  patientCardAutoPrint?: boolean;
  /** Present only for callers with opd.billing.read (doctors and nurses never see money). */
  bill?: BillView | null;
};

const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

/** The hospital's local calendar day as a UTC-midnight Date (Prisma @db.Date). */
export function localDate(now: Date, timeZone: string): Date {
  const { year, month, day } = zonedParts(now, timeZone);
  return new Date(Date.UTC(year, month - 1, day));
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown; cause?: { code?: unknown } } | null;
  return (
    e?.code === 'P2002' ||
    e?.code === '23505' ||
    e?.cause?.code === '23505' ||
    (typeof e?.message === 'string' && /duplicate key|unique constraint/i.test(e.message))
  );
}

/** "Mohammed Irfan (Receptionist)": the name, then the role(s) the person holds. */
export function billedByText(creator: {
  displayName: string;
  roleAssignments: Array<{ role: { name: string } }>;
}): string {
  const roles = [...new Set(creator.roleAssignments.map((a) => a.role.name))].sort();
  return roles.length > 0 ? `${creator.displayName} (${roles.join(', ')})` : creator.displayName;
}

export function toBillView(bill: VisitRow['bills'][number], detail: boolean): BillView {
  const base: BillView = {
    id: bill.id,
    billNumber: bill.billNumber,
    billType: bill.billType,
    billDate: bill.billDate.toISOString(),
    subtotalPaise: bill.subtotalPaise,
    taxPaise: bill.taxPaise,
    totalPaise: bill.totalPaise,
    paidPaise: bill.paidPaise,
    refundedPaise: bill.refundedPaise,
    paymentStatus: bill.paymentStatus,
    billedBy: billedByText(bill.creator),
  };
  if (!detail) {
    return base;
  }
  return {
    ...base,
    lines: bill.lines.map((l) => ({
      lineNo: l.lineNo,
      kind: l.kind,
      code: l.codeSnapshot,
      description: l.descriptionSnapshot,
      quantity: l.quantity,
      unitPricePaise: l.unitPricePaise,
      taxPaise: l.taxPaise,
      lineTotalPaise: l.lineTotalPaise,
      pricingNote: l.pricingNote,
    })),
    receipts: bill.receipts.map((r) => ({
      receiptNumber: r.receiptNumber,
      totalPaise: r.totalPaise,
      issuedAt: r.createdAt.toISOString(),
    })),
    payments: bill.payments.map((p) => ({
      id: p.id,
      receiptNumber: p.receipt.receiptNumber,
      amountPaise: p.amountPaise,
      paymentMode: p.paymentMode,
      referenceNo: p.referenceNo,
      paidAt: p.paidAt.toISOString(),
    })),
  };
}

const ymd = (d: Date) => ({
  year: d.getUTCFullYear(),
  month: d.getUTCMonth() + 1,
  day: d.getUTCDate(),
});

function ageAtVisit(
  dateOfBirth: Date | null,
  visitDate: Date,
): { ageYears: number | null; age: AgeParts | null } {
  if (!dateOfBirth) {
    return { ageYears: null, age: null };
  }
  const age = ageParts(ymd(dateOfBirth), ymd(visitDate));
  return { ageYears: age.years, age };
}

function toVisitView(
  row: VisitRow,
  tokenPrefix: string,
  opts: { withMoney: boolean; detail: boolean },
): VisitView {
  const consultationBill = row.bills.find((b) => b.billType === 'CONSULTATION') ?? row.bills[0];
  return {
    id: row.id,
    status: row.status,
    visitType: row.visitType,
    visitDate: isoDate(row.visitDate),
    branch: row.branch,
    patient: {
      id: row.patient.id,
      uhid: row.patient.uhid,
      name: row.patient.name,
      gender: row.patient.gender,
      dobIsEstimated: row.patient.dobIsEstimated,
      ...ageAtVisit(row.patient.dateOfBirth, row.visitDate),
    },
    doctor: row.doctor
      ? { id: row.doctor.id, code: row.doctor.code, name: row.doctor.user.displayName }
      : null,
    previousVisitId: row.previousVisitId,
    // the visit that carries an inpatient order: the lists say so, with the IP number
    ...(row.ipdOrders?.[0] ? { inpatientIpNumber: row.ipdOrders[0].admission.ipNumber } : {}),
    token:
      row.tokenNo !== null && row.tokenDate !== null
        ? { date: isoDate(row.tokenDate), no: row.tokenNo, label: `${tokenPrefix}${row.tokenNo}` }
        : null,
    queuedAt: row.queuedAt ? row.queuedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    receptionSymptoms: row.receptionSymptoms,
    createdByName: row.creator.displayName,
    ...(opts.withMoney
      ? { bill: consultationBill ? toBillView(consultationBill, opts.detail) : null }
      : {}),
  };
}

/**
 * Step 4a: OPD visit, consultation bill and cash payment.
 *
 * Everything for one "Take payment" click happens in ONE database transaction (visit, bill,
 * lines, registration-fee record, payment, ledger by trigger, token, audit), so nothing half-done
 * is ever stored and bill/receipt/token numbers have no gaps. The database itself refuses wrong
 * money (see migration 20261118100000). The branch always comes from the token.
 */
@Injectable()
export class OpdVisitsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly availability: DoctorAvailabilityService,
    private readonly numbering: NumberSeriesService,
    private readonly tokens: TokenCounterService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // ------------------------------------------------------------------- payment modes

  /**
   * Active payment modes of the hospital for the "take payment" screen: code, name and whether a
   * reference is needed (no ids). The default mode is listed first and named, with the most
   * payment lines one receipt may carry, so the screen hardcodes none of it.
   */
  async listPaymentModes(actor: Actor) {
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.paymentMode.findMany({
        where: { tenantId: actor.tenantId, active: true },
        orderBy: { name: 'asc' },
        select: { code: true, name: true, requiresReference: true },
      });
      const items = [
        ...rows.filter((r) => r.code === C.defaultPaymentModeCode),
        ...rows.filter((r) => r.code !== C.defaultPaymentModeCode),
      ];
      return {
        items,
        defaultCode: items.some((r) => r.code === C.defaultPaymentModeCode)
          ? C.defaultPaymentModeCode
          : (items[0]?.code ?? null),
        maxLines: C.maxPaymentLines,
      };
    });
  }

  // ----------------------------------------------------------------------------- doctors

  /** Doctors of the ACTIVE branch with today's availability and current fees (paise). */
  async listDoctors(actor: Actor) {
    const now = this.clock.now();
    return this.tenantDb.withTenant(async (tx) => {
      const profiles = await tx.doctorProfile.findMany({
        where: {
          tenantId: actor.tenantId,
          active: true,
          user: {
            isActive: true,
            userBranches: { some: { branchId: actor.branchId, isActive: true } },
          },
        },
        include: { user: { select: { displayName: true } } },
        orderBy: { code: 'asc' },
      });
      // fees of the active branch first, then the hospital-wide ones (Step 9: per-branch fees)
      const fees = await tx.doctorFee.findMany({
        where: {
          tenantId: actor.tenantId,
          doctorProfileId: { in: profiles.map((p) => p.id) },
          effectiveFrom: { lte: now },
          OR: [{ branchId: actor.branchId }, { branchId: null }],
        },
        orderBy: { effectiveFrom: 'desc' },
      });
      const items = [];
      for (const profile of profiles) {
        const availability = await this.availability.getAvailabilityInTx(
          tx,
          actor.tenantId,
          profile.id,
          actor.branchId,
          now,
        );
        const mine = fees.filter((f) => f.doctorProfileId === profile.id);
        // branch fee, else hospital-wide; a follow-up with none of its own costs the new-visit fee
        const feeFor = (type: 'NEW' | 'FOLLOW_UP') =>
          pickDoctorFee(mine, type, actor.branchId, now).fee?.amountPaise ?? null;
        items.push({
          id: profile.id,
          code: profile.code,
          name: profile.user.displayName,
          department: profile.department,
          available: availability.available,
          unavailableReason: availability.reason,
          outsideTimings: availability.outsideTimings,
          feeNewPaise: feeFor('NEW'),
          feeFollowUpPaise: feeFor('FOLLOW_UP'),
        });
      }
      return { items };
    });
  }

  // ------------------------------------------------------------------- create + take payment

  async createVisit(
    input: CreateVisitInput,
    actor: Actor,
  ): Promise<{ replayed: boolean; visit: VisitView }> {
    // The route needs opd.visits.create; taking the money is a separate permission.
    if (!(await this.access.can('opd.billing.collect', actor.branchId, 'OPD'))) {
      throw opdError(403, OpdErrorCode.FORBIDDEN);
    }
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.tenantDb.withTenant((tx) => this.createInTx(tx, input, actor));
      } catch (error) {
        // Same key sent at the same moment (double click): the other request won and has already
        // committed, so return ITS result. This also covers a request that priced a moment after
        // the other one charged the registration fee (its total no longer matched: PRICE_CHANGED
        // or PAYMENT_SUM_MISMATCH) and not only a unique-key violation.
        const replay = await this.tenantDb.withTenant((tx) => this.replayInTx(tx, input, actor));
        if (replay) {
          return replay;
        }
        if (!isUniqueViolation(error)) {
          throw error;
        }
        // Another visit of the same patient took the registration fee a moment before: retry once
        // so this request sees it and leaves the fee out.
        if (attempt >= C.createMaxAttempts) {
          throw error;
        }
      }
    }
  }

  private async replayInTx(
    tx: TenantTx,
    input: CreateVisitInput,
    actor: Actor,
  ): Promise<{ replayed: true; visit: VisitView } | null> {
    const bill = await tx.bill.findUnique({
      where: {
        tenantId_idempotencyKey: { tenantId: actor.tenantId, idempotencyKey: input.idempotencyKey },
      },
      include: { visit: true },
    });
    if (!bill) {
      return null;
    }
    const v = bill.visit;
    if (
      v.patientId !== input.patientId ||
      v.doctorProfileId !== input.doctorProfileId ||
      v.visitType !== input.visitType ||
      v.branchId !== actor.branchId
    ) {
      // The same key must never mean a different request.
      throw opdError(409, OpdErrorCode.IDEMPOTENCY_KEY_REUSED);
    }
    if (input.payments !== undefined || input.paymentModeCode !== undefined) {
      // ... nor a different way of paying (split lines or the single mode).
      const stored = await tx.payment.findMany({
        where: { tenantId: actor.tenantId, billId: bill.id },
        select: { amountPaise: true, paymentMode: { select: { code: true } } },
      });
      const asKey = (rows: Array<{ code: string; amount?: number }>) =>
        rows
          .map((r) => `${r.code}:${r.amount ?? ''}`)
          .sort()
          .join('|');
      const storedRows = stored.map((p) => ({ code: p.paymentMode.code, amount: p.amountPaise }));
      const same =
        input.payments !== undefined
          ? asKey(
              input.payments.map((p) => ({ code: p.paymentModeCode, amount: p.amountPaise })),
            ) === asKey(storedRows)
          : stored.length === 1 && storedRows[0]!.code === input.paymentModeCode;
      if (!same) {
        throw opdError(409, OpdErrorCode.IDEMPOTENCY_KEY_REUSED);
      }
    }
    const visit = await this.viewInTx(tx, actor, v.id, { withMoney: true, detail: true });
    return { replayed: true, visit };
  }

  private async createInTx(
    tx: TenantTx,
    input: CreateVisitInput,
    actor: Actor,
  ): Promise<{ replayed: boolean; visit: VisitView }> {
    const replay = await this.replayInTx(tx, input, actor);
    if (replay) {
      return replay;
    }

    const { tenantId, branchId, userId } = actor;
    const now = this.clock.now();

    const priced = await this.priceVisit(tx, input, actor, now);
    const { patient, doctor, fee, today, previousVisitId, consultationUnit, pricingNote } = priced;
    const { registration, totalPaise } = priced;
    if (input.expectedTotalPaise !== undefined && input.expectedTotalPaise !== totalPaise) {
      // The screen showed another total: collect nothing, let the receptionist look again.
      throw opdError(409, OpdErrorCode.PRICE_CHANGED, {
        totalPaise,
        expectedTotalPaise: input.expectedTotalPaise,
      });
    }

    // ---- payments (only needed when money is due): one or several modes, one receipt
    const plan = await this.planPayments(tx, input, totalPaise, tenantId);

    // ---- write everything (numbers are taken on THIS transaction: a rollback leaves no gap)
    const billNumber = await this.allocateNumber(tx, tenantId, 'BILL', now);
    const visit = await tx.opdVisit.create({
      data: {
        tenantId,
        branchId,
        patientId: patient.id,
        doctorProfileId: doctor.id,
        visitType: input.visitType,
        visitDate: today,
        previousVisitId,
        createdBy: userId,
        receptionSymptoms: input.receptionSymptoms?.trim() ? input.receptionSymptoms.trim() : null,
      },
    });
    const bill = await tx.bill.create({
      data: {
        tenantId,
        branchId,
        visitId: visit.id,
        billType: 'CONSULTATION',
        billNumber: billNumber.formatted,
        subtotalPaise: totalPaise,
        taxPaise: 0,
        totalPaise,
        idempotencyKey: input.idempotencyKey,
        createdBy: userId,
      },
    });
    await tx.billLine.create({
      data: {
        tenantId,
        billId: bill.id,
        lineNo: 1,
        kind: 'CONSULTATION',
        doctorFeeId: fee.id,
        codeSnapshot: doctor.code,
        descriptionSnapshot: doctor.user.displayName,
        quantity: 1,
        unitPricePaise: consultationUnit,
        taxRateBp: 0,
        taxPaise: 0,
        lineTotalPaise: consultationUnit,
        pricingNote,
      },
    });
    if (registration) {
      const line = await tx.billLine.create({
        data: {
          tenantId,
          billId: bill.id,
          lineNo: 2,
          kind: 'REGISTRATION',
          chargeItemId: registration.itemId,
          codeSnapshot: registration.code,
          descriptionSnapshot: registration.name,
          quantity: 1,
          unitPricePaise: registration.unit,
          taxRateBp: 0,
          taxPaise: 0,
          lineTotalPaise: registration.unit,
        },
      });
      await tx.patientRegistrationFee.create({
        data: { tenantId, patientId: patient.id, billLineId: line.id },
      });
    }

    const paid: Array<{ id: string; modeCode: string; amountPaise: number }> = [];
    if (plan.length > 0) {
      // ONE receipt (one number) for all payment lines of this bill.
      const receiptNo = await this.allocateNumber(tx, tenantId, 'RECEIPT', now);
      const receipt = await tx.receipt.create({
        data: {
          tenantId,
          billId: bill.id,
          branchId,
          receiptNumber: receiptNo.formatted,
          totalPaise,
          issuedBy: userId,
          idempotencyKey: input.idempotencyKey,
        },
      });
      for (const [index, line] of plan.entries()) {
        const payment = await tx.payment.create({
          data: {
            tenantId,
            billId: bill.id,
            branchId,
            receiptId: receipt.id,
            paymentModeId: line.modeId,
            amountPaise: line.amountPaise,
            referenceNo: line.referenceNo,
            receivedBy: userId,
            // The first line keeps the request key; later lines get a derived key that a
            // caller's key can never equal (the key pattern has no '#').
            idempotencyKey:
              index === 0 ? input.idempotencyKey : `${input.idempotencyKey}#${index + 1}`,
          },
        });
        paid.push({ id: payment.id, modeCode: line.modeCode, amountPaise: line.amountPaise });
      }
    }

    // The bill is settled (paid, or a free follow-up): the visit joins the queue (the database
    // refuses this transition for an unpaid bill).
    const token = await this.tokens.allocate({ tenantId, branchId, tx, now });
    await tx.opdVisit.update({
      where: { id: visit.id },
      data: {
        status: 'WAITING',
        tokenDate: new Date(`${token.tokenDate}T00:00:00.000Z`),
        tokenNo: token.tokenNo,
        queuedAt: now,
      },
    });

    // Audit: ids, amounts and codes only (no names, phones or other personal values).
    await tx.auditLog.create({
      data: {
        tenantId,
        actorUserId: userId,
        branchId,
        action: OPD_AUDIT.visitCreated,
        entityType: 'opd_visit',
        entityId: visit.id,
        metadata: {
          billId: bill.id,
          visitType: input.visitType,
          doctorProfileId: doctor.id,
          totalPaise,
          registrationCharged: registration !== null,
          freeFollowUp: pricingNote === 'FOLLOW_UP_FREE_WINDOW',
          freeRepeatVisit: pricingNote === 'REPEAT_VISIT_FREE_WINDOW',
        },
      },
    });
    for (const p of paid) {
      await tx.auditLog.create({
        data: {
          tenantId,
          actorUserId: userId,
          branchId,
          action: OPD_AUDIT.paymentReceived,
          entityType: 'payment',
          entityId: p.id,
          metadata: {
            billId: bill.id,
            amountPaise: p.amountPaise,
            paymentModeCode: p.modeCode,
            paymentLines: paid.length,
          },
        },
      });
    }

    const view = await this.viewInTx(tx, actor, visit.id, { withMoney: true, detail: true });
    return { replayed: false, visit: view };
  }

  /** The payment lines of this request, checked (shared with the investigations bill). */
  private planPayments(
    tx: TenantTx,
    input: CreateVisitInput,
    totalPaise: number,
    tenantId: string,
  ): Promise<PaymentPlanLine[]> {
    return planPayments(tx, input, totalPaise, tenantId);
  }

  // ------------------------------------------------------------------------ pricing

  /**
   * Everything that decides the price and whether the visit may be made (tax, patient, doctor,
   * branch membership, availability, fees, follow-up window, registration fee). Used by BOTH the
   * preview and the real create, so the amount shown is the amount charged.
   */
  private async priceVisit(tx: TenantTx, input: PreviewInput, actor: Actor, now: Date) {
    const { tenantId, branchId } = actor;

    const settings = await tx.opdSettings.findUnique({ where: { tenantId } });
    if (settings?.taxEnabled) {
      // Tax columns exist but the tax rules are not decided yet: never bill wrongly in silence.
      throw opdError(501, OpdErrorCode.TAX_NOT_SUPPORTED);
    }
    const timeZone = settings?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone;
    const followUpFreeDays = settings?.followUpFreeDays ?? OPD_SETTINGS_DEFAULTS.followUpFreeDays;
    const repeatFreeHours =
      settings?.repeatVisitFreeHours ?? OPD_SETTINGS_DEFAULTS.repeatVisitFreeHours;

    const patient = await tx.patient.findFirst({
      where: { id: input.patientId, tenantId, isActive: true },
      select: { id: true },
    });
    if (!patient) {
      throw opdError(404, OpdErrorCode.PATIENT_NOT_FOUND);
    }

    const doctor = await tx.doctorProfile.findFirst({
      where: { id: input.doctorProfileId, tenantId, active: true, user: { isActive: true } },
      include: { user: { select: { displayName: true } } },
    });
    if (!doctor) {
      throw opdError(404, OpdErrorCode.DOCTOR_NOT_FOUND);
    }
    const inBranch = await tx.userBranch.findFirst({
      where: { tenantId, userId: doctor.userId, branchId, isActive: true },
      select: { id: true },
    });
    if (!inBranch) {
      throw opdError(400, OpdErrorCode.DOCTOR_NOT_IN_BRANCH);
    }
    const availability = await this.availability.getAvailabilityInTx(
      tx,
      tenantId,
      doctor.id,
      branchId,
      now,
    );
    if (!availability.available) {
      throw opdError(400, OpdErrorCode.DOCTOR_UNAVAILABLE, { reason: availability.reason });
    }

    // ---- prices (the amount is never taken from the request)
    const { fee } = await resolveDoctorFee(tx, tenantId, doctor.id, input.visitType, now, branchId);
    if (!fee) {
      throw opdError(409, OpdErrorCode.FEE_NOT_CONFIGURED, { what: 'CONSULTATION' });
    }
    const today = localDate(now, timeZone);

    let previousVisitId: string | null = null;
    let consultationUnit = fee.amountPaise;
    let pricingNote: string | null = null;
    if (input.visitType === 'FOLLOW_UP') {
      const previous = await tx.opdVisit.findFirst({
        where: {
          tenantId,
          patientId: patient.id,
          doctorProfileId: doctor.id,
          status: 'COMPLETED',
          // a reception scan order and a Report review are not consultations to follow up
          visitType: { notIn: ['SCAN_ORDER', 'REPORT_REVIEW'] },
        },
        orderBy: { visitDate: 'desc' },
        select: { id: true, visitDate: true },
      });
      if (!previous) {
        throw opdError(400, OpdErrorCode.FOLLOW_UP_NEEDS_PREVIOUS_VISIT);
      }
      previousVisitId = previous.id;
      const daysSince = Math.floor((today.getTime() - previous.visitDate.getTime()) / C.msPerDay);
      if (daysSince <= followUpFreeDays) {
        consultationUnit = 0;
        pricingNote = 'FOLLOW_UP_FREE_WINDOW';
      }
    }

    // Repeat visit with the same doctor inside the hospital's window (hours; 0 = off): free, even
    // when "New" was picked. The window counts from the last visit that really PAID a consultation
    // (queued, not cancelled, consultation line above zero), so a free repeat never extends it.
    if (consultationUnit > 0 && repeatFreeHours > 0) {
      const anchor = await tx.opdVisit.findFirst({
        where: {
          tenantId,
          patientId: patient.id,
          doctorProfileId: doctor.id,
          status: { not: 'CANCELLED' },
          queuedAt: { not: null },
          bills: {
            some: {
              paymentStatus: 'PAID',
              lines: { some: { kind: 'CONSULTATION', unitPricePaise: { gt: 0 } } },
            },
          },
        },
        orderBy: { queuedAt: 'desc' },
        select: { queuedAt: true },
      });
      if (
        anchor?.queuedAt &&
        now.getTime() - anchor.queuedAt.getTime() < repeatFreeHours * C.msPerHour
      ) {
        consultationUnit = 0;
        pricingNote = 'REPEAT_VISIT_FREE_WINDOW';
      }
    }

    // Registration fee: once per patient, across all branches (the database guarantees it).
    let registration: { itemId: string; code: string; name: string; unit: number } | null = null;
    const alreadyCharged = await tx.patientRegistrationFee.findFirst({
      where: { tenantId, patientId: patient.id, voidedAt: null },
      select: { id: true },
    });
    if (!alreadyCharged) {
      const item = await tx.chargeItem.findFirst({
        where: { tenantId, kind: 'REGISTRATION', active: true },
        orderBy: { code: 'asc' },
      });
      if (item) {
        const price = await tx.chargeItemPrice.findFirst({
          where: { tenantId, chargeItemId: item.id, effectiveFrom: { lte: now } },
          orderBy: { effectiveFrom: 'desc' },
        });
        if (!price) {
          throw opdError(409, OpdErrorCode.FEE_NOT_CONFIGURED, { what: 'REGISTRATION' });
        }
        registration = {
          itemId: item.id,
          code: item.code,
          name: item.name,
          unit: price.amountPaise,
        };
      }
    }
    const totalPaise = consultationUnit + (registration?.unit ?? 0);

    return {
      patient,
      doctor,
      fee,
      today,
      timeZone,
      previousVisitId,
      consultationUnit,
      pricingNote,
      registration,
      totalPaise,
    };
  }

  /**
   * What "Take payment" would charge, without writing anything and without taking any number.
   * Same checks and the same refusals as the real create.
   */
  async previewVisit(input: PreviewInput, actor: Actor) {
    const now = this.clock.now();
    return this.tenantDb.withTenant(async (tx) => {
      const priced = await this.priceVisit(tx, input, actor, now);
      const sameDay = await tx.opdVisit.count({
        where: {
          tenantId: actor.tenantId,
          patientId: priced.patient.id,
          doctorProfileId: priced.doctor.id,
          visitDate: priced.today,
          status: { not: 'CANCELLED' },
          // a reception scan order and a Report review (free, no token) are not a paid visit with the doctor
          visitType: { notIn: ['SCAN_ORDER', 'REPORT_REVIEW'] },
        },
      });
      const lines = [
        {
          kind: 'CONSULTATION',
          code: priced.doctor.code,
          description: priced.doctor.user.displayName,
          quantity: 1,
          unitPricePaise: priced.consultationUnit,
          lineTotalPaise: priced.consultationUnit,
          pricingNote: priced.pricingNote,
        },
        ...(priced.registration
          ? [
              {
                kind: 'REGISTRATION',
                code: priced.registration.code,
                description: priced.registration.name,
                quantity: 1,
                unitPricePaise: priced.registration.unit,
                lineTotalPaise: priced.registration.unit,
                pricingNote: null,
              },
            ]
          : []),
      ];
      return {
        visitType: input.visitType,
        visitDate: isoDate(priced.today),
        doctor: {
          id: priced.doctor.id,
          code: priced.doctor.code,
          name: priced.doctor.user.displayName,
        },
        lines,
        totalPaise: priced.totalPaise,
        followUpFree: priced.pricingNote === 'FOLLOW_UP_FREE_WINDOW',
        repeatVisitFree: priced.pricingNote === 'REPEAT_VISIT_FREE_WINDOW',
        registrationIncluded: priced.registration !== null,
        /** The patient already has a visit with this doctor today (any branch): a warning only. */
        sameDayVisitWithDoctor: sameDay > 0,
      };
    });
  }

  // ------------------------------------------------------------------------------- reads

  /** One visit of the ACTIVE branch. Money only for callers with opd.billing.read. */
  async getVisit(visitId: string, actor: Actor): Promise<VisitView> {
    return this.tenantDb.withTenant(async (tx) => {
      const scope = await this.readScope(tx, actor);
      const row = await tx.opdVisit.findFirst({
        where: {
          id: visitId,
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          ...(scope.ownDoctorId ? { doctorProfileId: scope.ownDoctorId } : {}),
        },
        include: VISIT_INCLUDE,
      });
      if (!row) {
        throw opdError(404, OpdErrorCode.VISIT_NOT_FOUND);
      }
      const settings = await tx.opdSettings.findUnique({
        where: { tenantId: actor.tenantId },
        select: { patientCardAutoPrint: true },
      });
      return {
        ...toVisitView(row, await this.tokenPrefix(tx, actor.tenantId), {
          withMoney: scope.withMoney,
          detail: true,
        }),
        patientCardAutoPrint: settings?.patientCardAutoPrint ?? false,
      };
    });
  }

  /**
   * Reception changes (or clears) the symptoms of a visit. Only until the doctor starts the
   * consultation (the database refuses it afterwards too), and only in the active branch.
   */
  async setReceptionSymptoms(visitId: string, text: string, actor: Actor): Promise<VisitView> {
    return this.tenantDb.withTenant(async (tx) => {
      const row = await tx.opdVisit.findFirst({
        where: { id: visitId, tenantId: actor.tenantId, branchId: actor.branchId },
        select: { id: true, status: true, consultationStartedAt: true },
      });
      if (!row) {
        throw opdError(404, OpdErrorCode.VISIT_NOT_FOUND);
      }
      if (row.consultationStartedAt !== null || ['COMPLETED', 'CANCELLED'].includes(row.status)) {
        throw opdError(409, OpdErrorCode.CONSULTATION_STARTED);
      }
      const value = text.trim() ? text.trim() : null;
      await tx.opdVisit.updateMany({
        where: { id: row.id, tenantId: actor.tenantId },
        data: { receptionSymptoms: value },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: 'OPD_VISIT_SYMPTOMS_CHANGE',
          entityType: 'opd_visit',
          entityId: row.id,
          // the words are never stored in the audit log, only that they changed
          metadata: { changed: ['receptionSymptoms'], cleared: value === null },
        },
      });
      const scope = await this.readScope(tx, actor);
      return this.viewInTx(tx, actor, row.id, { withMoney: scope.withMoney, detail: true });
    });
  }

  /** Visits of one patient in the ACTIVE branch, newest first (bill summary only). */
  async listForPatient(patientId: string, actor: Actor, page: number, pageSize: number) {
    return this.tenantDb.withTenant(async (tx) => {
      const patient = await tx.patient.findFirst({
        where: { id: patientId, tenantId: actor.tenantId },
        select: { id: true },
      });
      if (!patient) {
        throw opdError(404, OpdErrorCode.PATIENT_NOT_FOUND);
      }
      const scope = await this.readScope(tx, actor);
      const where: Prisma.OpdVisitWhereInput = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        patientId,
        ...(scope.ownDoctorId ? { doctorProfileId: scope.ownDoctorId } : {}),
      };
      const [total, rows, prefix] = await Promise.all([
        tx.opdVisit.count({ where }),
        tx.opdVisit.findMany({
          where,
          include: VISIT_INCLUDE,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        this.tokenPrefix(tx, actor.tenantId),
      ]);
      return {
        items: rows.map((r) =>
          toVisitView(r, prefix, { withMoney: scope.withMoney, detail: false }),
        ),
        total,
        page,
        pageSize,
      };
    });
  }

  /**
   * Every bill of one patient in the ACTIVE branch (consultation and tests), newest first.
   * Needs opd.billing.read (the route enforces it). Visit status is included for refund UI.
   */
  async listBillsForPatient(patientId: string, actor: Actor, page: number, pageSize: number) {
    return this.tenantDb.withTenant(async (tx) => {
      const patient = await tx.patient.findFirst({
        where: { id: patientId, tenantId: actor.tenantId },
        select: { id: true },
      });
      if (!patient) {
        throw opdError(404, OpdErrorCode.PATIENT_NOT_FOUND);
      }
      const where: Prisma.BillWhereInput = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        visit: { patientId },
      };
      const [total, rows] = await Promise.all([
        tx.bill.count({ where }),
        tx.bill.findMany({
          where,
          select: {
            id: true,
            visitId: true,
            billNumber: true,
            billType: true,
            billDate: true,
            totalPaise: true,
            paidPaise: true,
            refundedPaise: true,
            paymentStatus: true,
            visit: { select: { status: true } },
          },
          orderBy: [{ billDate: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      return {
        items: rows.map((row) => ({
          id: row.id,
          visitId: row.visitId,
          billNumber: row.billNumber,
          billType: row.billType,
          billDate: row.billDate.toISOString(),
          totalPaise: row.totalPaise,
          paidPaise: row.paidPaise,
          refundedPaise: row.refundedPaise,
          paymentStatus: row.paymentStatus,
          visitStatus: row.visit.status,
        })),
        total,
        page,
        pageSize,
      };
    });
  }

  /**
   * The summary the patient page shows on its Overview tab, in ONE database transaction and with fixed limits (the
   * last three visits, the last three bills, three other patients with the same phone), so the page never loads whole
   * lists. Who sees what:
   *  - visits need opd.visits.read (a doctor without billing sees only their own visits, as in the Visits tab);
   *  - the fee of a visit and the bills need opd.billing.read;
   *  - the diagnosis of a completed visit needs opd.notes.read (reception only ever gets the symptoms line);
   *  - everything is the ACTIVE branch and this hospital; the other patients with the same phone are this hospital's.
   * A part the caller may not see is null, so the screen hides that card.
   */
  async getPatientOverview(patientId: string, actor: Actor): Promise<PatientOverview> {
    const [canVisits, canBills, canClinical, canIpdMoney] = await Promise.all([
      this.access.can('opd.visits.read', actor.branchId, 'OPD'),
      this.access.can('opd.billing.read', actor.branchId, 'OPD'),
      this.access.can('opd.notes.read', actor.branchId, 'OPD'),
      this.access.can('ipd.charges.read', actor.branchId, 'IPD'),
    ]);
    return this.tenantDb.withTenant(async (tx) => {
      const patient = await tx.patient.findFirst({
        where: { id: patientId, tenantId: actor.tenantId },
        select: { id: true, phone: true, registeredBranch: { select: { name: true } } },
      });
      if (!patient) {
        throw opdError(404, OpdErrorCode.PATIENT_NOT_FOUND);
      }
      const settings = await tx.opdSettings.findUnique({ where: { tenantId: actor.tenantId } });
      const timeZone = settings?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone;
      const followUpDays = settings?.followUpFreeDays ?? OPD_SETTINGS_DEFAULTS.followUpFreeDays;
      const today = localDate(this.clock.now(), timeZone);
      const scope = await this.readScope(tx, actor);
      const L = PATIENT_OVERVIEW_LIMITS;

      const visitWhere: Prisma.OpdVisitWhereInput = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        patientId,
        // the Latest and Recent visits cards and the counts leave out a reception scan order (the Visits tab shows it)
        visitType: { not: 'SCAN_ORDER' },
        ...(scope.ownDoctorId ? { doctorProfileId: scope.ownDoctorId } : {}),
      };
      const billWhere: Prisma.BillWhereInput = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        visit: { patientId },
      };

      type VisitSummaryRow = {
        id: string;
        status: string;
        visitType: string;
        visitDate: Date;
        createdAt: Date;
        tokenNo: number | null;
        receptionSymptoms: string | null;
        doctor: { user: { displayName: string }; department: string | null };
        bills?: Array<{ totalPaise: number }>;
        consultation?: { status: string; diagnosis: string | null } | null;
      };

      const loadVisits = async (): Promise<
        PatientOverview['visits'] & { followUp: PatientOverview['followUp'] }
      > => {
        const [total, rows, prefix, lastCompleted] = await Promise.all([
          tx.opdVisit.count({ where: visitWhere }),
          tx.opdVisit.findMany({
            where: visitWhere,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: L.recentVisits,
            select: {
              id: true,
              status: true,
              visitType: true,
              visitDate: true,
              createdAt: true,
              tokenNo: true,
              receptionSymptoms: true,
              doctor: { select: { department: true, user: { select: { displayName: true } } } },
              ...(canBills
                ? {
                    bills: {
                      where: { billType: 'CONSULTATION' },
                      select: { totalPaise: true },
                      take: 1,
                    },
                  }
                : {}),
              ...(canClinical
                ? { consultation: { select: { status: true, diagnosis: true } } }
                : {}),
            },
          }),
          this.tokenPrefix(tx, actor.tenantId),
          tx.opdVisit.findFirst({
            where: { ...visitWhere, status: 'COMPLETED' },
            orderBy: [{ visitDate: 'desc' }, { createdAt: 'desc' }],
            select: {
              visitDate: true,
              doctor: { select: { user: { select: { displayName: true } } } },
            },
          }),
        ]);
        const items: OverviewVisit[] = (rows as unknown as VisitSummaryRow[]).map((r) => ({
          id: r.id,
          visitDate: isoDate(r.visitDate),
          createdAt: r.createdAt.toISOString(),
          status: r.status,
          visitType: r.visitType,
          token: r.tokenNo !== null ? { label: `${prefix}${r.tokenNo}` } : null,
          doctor: { name: r.doctor.user.displayName, department: r.doctor.department },
          receptionSymptoms: r.receptionSymptoms,
          ...(canBills ? { feePaise: r.bills?.[0]?.totalPaise ?? null } : {}),
          ...(canClinical
            ? {
                diagnosis: r.consultation?.status === 'COMPLETED' ? r.consultation.diagnosis : null,
              }
            : {}),
        }));
        const until = lastCompleted
          ? followUpFreeUntil(lastCompleted.visitDate, today, followUpDays)
          : null;
        return {
          total,
          items,
          followUp:
            lastCompleted && until
              ? {
                  until,
                  days: followUpDays,
                  doctorName: lastCompleted.doctor?.user.displayName ?? '',
                }
              : null,
        };
      };

      const loadBills = async (): Promise<NonNullable<PatientOverview['bills']>> => {
        const [total, rows, sums] = await Promise.all([
          tx.bill.count({ where: billWhere }),
          tx.bill.findMany({
            where: billWhere,
            orderBy: [{ billDate: 'desc' }, { id: 'desc' }],
            take: L.recentBills,
            select: {
              id: true,
              visitId: true,
              billNumber: true,
              billType: true,
              billDate: true,
              totalPaise: true,
              paidPaise: true,
              refundedPaise: true,
              payments: {
                orderBy: { paidAt: 'asc' },
                select: {
                  paymentMode: { select: { name: true } },
                  receipt: { select: { receiptNumber: true } },
                },
              },
            },
          }),
          tx.bill.aggregate({ where: billWhere, _sum: { paidPaise: true, refundedPaise: true } }),
        ]);
        const items: OverviewBill[] = rows.map((b) => ({
          id: b.id,
          visitId: b.visitId,
          billNumber: b.billNumber,
          billType: b.billType,
          billDate: b.billDate.toISOString(),
          totalPaise: b.totalPaise,
          paidPaise: b.paidPaise,
          refundedPaise: b.refundedPaise,
          receiptNumbers: [...new Set(b.payments.map((p) => p.receipt.receiptNumber))],
          modes: [...new Set(b.payments.map((p) => p.paymentMode.name))],
        }));
        return {
          total,
          items,
          netPaidPaise: (sums._sum.paidPaise ?? 0) - (sums._sum.refundedPaise ?? 0),
        };
      };

      const loadIpdDeposits = async (): Promise<PatientOverview['ipdDeposits']> => {
        const where = {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          admission: { patientId },
        };
        const [paid, back] = await Promise.all([
          tx.payment.aggregate({ where, _sum: { amountPaise: true } }),
          tx.refund.aggregate({ where, _sum: { amountPaise: true } }),
        ]);
        const depositPaise = paid._sum.amountPaise ?? 0;
        return depositPaise > 0
          ? { depositPaise, refundedPaise: back._sum.amountPaise ?? 0 }
          : undefined;
      };

      const [ipdDeposits, visits, bills, samePhone] = await Promise.all([
        canIpdMoney ? loadIpdDeposits() : Promise.resolve(undefined),
        canVisits ? loadVisits() : Promise.resolve(null),
        canBills ? loadBills() : Promise.resolve(null),
        patient.phone
          ? tx.patient.findMany({
              where: {
                tenantId: actor.tenantId,
                phone: patient.phone,
                id: { not: patientId },
                isActive: true,
              },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
              take: L.samePhone,
              select: { id: true, uhid: true, name: true, gender: true, dateOfBirth: true },
            })
          : Promise.resolve([]),
      ]);

      return {
        registeredBranchName: patient.registeredBranch.name,
        visits: visits ? { total: visits.total, items: visits.items } : null,
        bills,
        ...(ipdDeposits ? { ipdDeposits } : {}),
        followUp: visits?.followUp ?? null,
        samePhone: samePhone.map((p) => ({
          id: p.id,
          uhid: p.uhid,
          name: p.name,
          gender: p.gender,
          ageYears: ageAtVisit(p.dateOfBirth, today).ageYears,
        })),
      };
    });
  }

  // ----------------------------------------------------------------------------- helpers

  private async viewInTx(
    tx: TenantTx,
    actor: Actor,
    visitId: string,
    opts: { withMoney: boolean; detail: boolean },
  ): Promise<VisitView> {
    const row = await tx.opdVisit.findFirstOrThrow({
      where: { id: visitId, tenantId: actor.tenantId },
      include: VISIT_INCLUDE,
    });
    return toVisitView(row, await this.tokenPrefix(tx, actor.tenantId), opts);
  }

  private allocateNumber(tx: TenantTx, tenantId: string, series: 'BILL' | 'RECEIPT', now: Date) {
    return allocateBillingNumber(this.numbering, tx, tenantId, series, now);
  }

  private async tokenPrefix(tx: TenantTx, tenantId: string): Promise<string> {
    const settings = await tx.opdSettings.findUnique({ where: { tenantId } });
    return settings?.tokenPrefix ?? OPD_SETTINGS_DEFAULTS.tokenPrefix;
  }

  /**
   * Who sees what: money needs opd.billing.read; a doctor (who cannot read bills) sees only
   * their own visits. Everyone sees only the ACTIVE branch.
   */
  private async readScope(
    tx: TenantTx,
    actor: Actor,
  ): Promise<{ withMoney: boolean; ownDoctorId: string | null }> {
    const withMoney = await this.access.can('opd.billing.read', actor.branchId, 'OPD');
    const profile = await tx.doctorProfile.findFirst({
      where: { tenantId: actor.tenantId, userId: actor.userId },
      select: { id: true },
    });
    return { withMoney, ownDoctorId: profile && !withMoney ? profile.id : null };
  }
}
