import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { InvestigationsService } from '../opd-investigations/investigations.service';
import type { BillInvestigationsDto } from '../opd-investigations/dto/investigations.dto';
import { OPD_VISITS_CONFIG as V } from '../opd-visits/opd-visits.config';
import { BILL_INCLUDE, toBillView } from '../opd-visits/opd-visits.service';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { notFound } from '../radiology-core/radiology-errors';
import { RADIOLOGY_AUDIT, RADIOLOGY_CONFIG as C } from '../radiology-core/radiology.config';

export type StudyBrief = {
  id: string;
  code: string;
  name: string;
  modality: string | null;
  status: string;
};

export type RadiologyBillRow = {
  id: string;
  billNumber: string;
  billDate: string;
  createdAt: string;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  patient: { id: string; uhid: string; name: string };
  scans: StudyBrief[];
  /** True once a scan of the bill is done: the database refuses a refund from then on. */
  refundBlocked: boolean;
};

const briefOf = (s: {
  id: string;
  codeSnapshot: string;
  nameSnapshot: string;
  modality: string | null;
  status: string;
}): StudyBrief => ({
  id: s.id,
  code: s.codeSnapshot,
  name: s.nameSnapshot,
  modality: s.modality,
  status: s.status,
});

const isDone = (status: string): boolean => status === 'DONE' || status === 'REPORTED';

const STUDY_BRIEF_SELECT = {
  id: true,
  codeSnapshot: true,
  nameSnapshot: true,
  modality: true,
  status: true,
} as const;

/**
 * Radiology R3: billing and payment of scans at reception. The bill, its lines, the receipt, the payments, the ledger and
 * the numbers are the OPD ones (InvestigationsService); this service only asks it to bill the scans, takes the work item
 * for each paid scan in the SAME transaction, and lists and prints the scan bills. Nothing here accepts a price.
 */
@Injectable()
export class RadiologyBillingService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly investigations: InvestigationsService,
  ) {}

  /**
   * The payment modes for the "take payment" box, same answer as the OPD one. The Radiology counter holds
   * radiology.bills.collect and not the OPD collect code, so it asks here (no ids, nothing but code, name and whether a
   * reference is needed).
   */
  async paymentModes(actor: RadiologyActor) {
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.paymentMode.findMany({
        where: { tenantId: actor.tenantId, active: true },
        orderBy: { name: 'asc' },
        select: { code: true, name: true, requiresReference: true },
      });
      const items = [
        ...rows.filter((r) => r.code === V.defaultPaymentModeCode),
        ...rows.filter((r) => r.code !== V.defaultPaymentModeCode),
      ];
      return {
        items,
        defaultCode: items.some((r) => r.code === V.defaultPaymentModeCode)
          ? V.defaultPaymentModeCode
          : (items[0]?.code ?? null),
        maxLines: V.maxPaymentLines,
      };
    });
  }

  async bill(actor: RadiologyActor, visitId: string, body: BillInvestigationsDto) {
    const result = await this.investigations.billInvestigations(
      visitId,
      body,
      actor,
      'RADIOLOGY_ONLY',
      {
        afterBilled: async (tx, info) => {
          const items = await tx.chargeItem.findMany({
            where: {
              tenantId: actor.tenantId,
              id: { in: info.orders.map((o) => o.chargeItemId) },
            },
            select: {
              id: true,
              modality: true,
              radiologyProfile: { select: { contrastPossible: true } },
            },
          });
          const byId = new Map(items.map((i) => [i.id, i]));
          for (const o of info.orders) {
            const item = byId.get(o.chargeItemId);
            const study = await tx.radiologyStudy.create({
              data: {
                tenantId: actor.tenantId,
                branchId: actor.branchId,
                visitId: info.visitId,
                patientId: info.patientId,
                orderId: o.orderId,
                billId: info.billId,
                billLineId: o.billLineId,
                chargeItemId: o.chargeItemId,
                codeSnapshot: o.code,
                nameSnapshot: o.name,
                modality: item?.modality ?? null,
                contrastPossible: item?.radiologyProfile?.contrastPossible ?? false,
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
                metadata: { billId: info.billId, visitId: info.visitId },
              },
            });
          }
        },
      },
    );
    const studies = await this.tenantDb.withTenant((tx) =>
      tx.radiologyStudy.findMany({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, billId: result.bill.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: STUDY_BRIEF_SELECT,
      }),
    );
    return {
      replayed: result.replayed,
      visitId: result.visitId,
      bill: result.bill,
      scans: studies.map(briefOf),
    };
  }

  async list(
    actor: RadiologyActor,
    query: { q?: string; page: number; pageSize: number },
  ): Promise<{ items: RadiologyBillRow[]; total: number; page: number; pageSize: number }> {
    const q = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    const where: Prisma.BillWhereInput = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      billType: 'INVESTIGATION',
      radiologyStudies: { some: {} },
      ...(q
        ? {
            OR: [
              { billNumber: { contains: q, mode: 'insensitive' } },
              { visit: { patient: { name: { contains: q, mode: 'insensitive' } } } },
              { visit: { patient: { uhid: { contains: q, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };
    return this.tenantDb.withTenant(async (tx) => {
      const total = await tx.bill.count({ where });
      const rows = await tx.bill.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          billNumber: true,
          billDate: true,
          createdAt: true,
          totalPaise: true,
          paidPaise: true,
          refundedPaise: true,
          visit: { select: { patient: { select: { id: true, uhid: true, name: true } } } },
          radiologyStudies: { orderBy: [{ createdAt: 'asc' }], select: STUDY_BRIEF_SELECT },
        },
      });
      return {
        items: rows.map((b) => ({
          id: b.id,
          billNumber: b.billNumber,
          billDate: new Date(b.billDate).toISOString().slice(0, 10),
          createdAt: b.createdAt.toISOString(),
          totalPaise: b.totalPaise,
          paidPaise: b.paidPaise,
          refundedPaise: b.refundedPaise,
          patient: b.visit.patient,
          scans: b.radiologyStudies.map(briefOf),
          refundBlocked: b.radiologyStudies.some((s) => isDone(s.status)),
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
      };
    });
  }

  /** What the receipt print page needs. Every print is audited; a later print is marked as a duplicate. */
  async printData(actor: RadiologyActor, billId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const bill = await this.scanBill(tx, actor, billId);
      const earlier = await tx.auditLog.count({
        where: {
          tenantId: actor.tenantId,
          action: RADIOLOGY_AUDIT.billPrint,
          entityType: 'bill',
          entityId: billId,
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: RADIOLOGY_AUDIT.billPrint,
          entityType: 'bill',
          entityId: billId,
          metadata: { duplicate: earlier > 0 },
        },
      });
      const view = toBillView(bill, true);
      return {
        duplicate: earlier > 0,
        bill: view,
        patient: bill.visit.patient,
        doctorName: bill.visit.doctor.user.displayName,
        scans: bill.radiologyStudies.map(briefOf),
        refundBlocked: bill.radiologyStudies.some((s) => isDone(s.status)),
      };
    });
  }

  async one(actor: RadiologyActor, billId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const bill = await this.scanBill(tx, actor, billId);
      return {
        bill: toBillView(bill, true),
        patient: bill.visit.patient,
        scans: bill.radiologyStudies.map(briefOf),
        refundBlocked: bill.radiologyStudies.some((s) => isDone(s.status)),
      };
    });
  }

  private async scanBill(tx: TenantTx, actor: RadiologyActor, billId: string) {
    const bill = await tx.bill.findFirst({
      where: {
        id: billId,
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        billType: 'INVESTIGATION',
        radiologyStudies: { some: {} },
      },
      include: {
        ...BILL_INCLUDE,
        radiologyStudies: { orderBy: [{ createdAt: 'asc' }], select: STUDY_BRIEF_SELECT },
        visit: {
          select: {
            patient: { select: { id: true, uhid: true, name: true, gender: true } },
            doctor: { select: { user: { select: { displayName: true } } } },
          },
        },
      },
    });
    return bill ?? notFound();
  }
}
