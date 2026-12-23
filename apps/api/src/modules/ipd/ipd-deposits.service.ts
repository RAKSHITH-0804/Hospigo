import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { ActivityService } from '../activity/activity.service';
import { NumberSeriesService } from '../numbering/number-series.service';
import { billedByText } from '../opd-visits/opd-visits.service';
import type { IpdActor } from './ipd-actor';
import { lockAdmission } from './ipd-bring-up-to-date';
import { conflict, invalid, notFound } from './ipd-errors';
import { parseDeposit } from './ipd-money.rules';
import { assertDiscountsCovered, assertOpen, auditAdmission, moneyWrite } from './ipd-money.shared';
import { IPD_AUDIT } from './ipd.config';

/**
 * Deposits of an admission. A deposit is a receipt and one payment of the shared money tables, with the
 * admission instead of a bill, so the daily collection and the ledger see it like any other money.
 */
@Injectable()
export class IpdDepositsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly activity: ActivityService,
    private readonly numbering: NumberSeriesService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** What the deposit box needs: the hospital's payment modes and the suggested amounts (0 means none). */
  async options(actor: IpdActor) {
    return this.tenantDb.withTenant(async (tx) => {
      const [modes, settings] = await Promise.all([
        tx.paymentMode.findMany({
          where: { tenantId: actor.tenantId, active: true },
          select: { code: true, name: true, requiresReference: true },
          orderBy: [{ createdAt: 'asc' }, { code: 'asc' }],
        }),
        tx.ipdSettings.findUnique({
          where: { tenantId_branchId: { tenantId: actor.tenantId, branchId: actor.branchId } },
        }),
      ]);
      return {
        modes,
        suggestedPaise: settings?.depositIpdPaise ?? 0,
        suggestedSurgeryPaise: settings?.depositSurgeryPaise ?? 0,
      };
    });
  }

  async collect(actor: IpdActor, admissionId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseDeposit(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const admission = await lockAdmission(tx, actor, admissionId, now);
      this.activity.label(admission.ipNumber);

      // the same request again answers the receipt it made, even if the admission has moved on since
      const again = await tx.receipt.findFirst({
        where: { tenantId: actor.tenantId, idempotencyKey: input.idempotencyKey },
        include: { payments: { include: { paymentMode: { select: { code: true } } } } },
      });
      if (again) {
        const [line, ...more] = again.payments;
        const same =
          again.admissionId === admissionId &&
          again.totalPaise === input.amountPaise &&
          more.length === 0 &&
          line?.paymentMode.code === input.paymentModeCode &&
          line.referenceNo === input.referenceNo;
        return same
          ? { id: again.id, receiptNumber: again.receiptNumber }
          : conflict('REQUEST_KEY_REUSED');
      }

      assertOpen(admission);
      await assertDiscountsCovered(tx, actor.tenantId, admissionId);
      const mode = await tx.paymentMode.findFirst({
        where: { tenantId: actor.tenantId, code: input.paymentModeCode, active: true },
      });
      if (!mode) return invalid('paymentModeCode', 'PAYMENT_MODE_NOT_AVAILABLE');
      if (mode.requiresReference && !input.referenceNo) {
        return invalid('referenceNo', 'REFERENCE_REQUIRED');
      }

      // the number is taken last but one: its counter row stays locked until the deposit commits
      const receiptNumber = await this.receiptNumber(tx, actor.tenantId, now);
      const money = { tenantId: actor.tenantId, branchId: actor.branchId, admissionId };
      const receipt = await tx.receipt.create({
        data: {
          ...money,
          receiptNumber,
          totalPaise: input.amountPaise,
          issuedBy: actor.userId,
          idempotencyKey: input.idempotencyKey,
        },
      });
      // the database stamps the time of a deposit, the same moment as the ledger row its trigger writes
      await tx.payment.create({
        data: {
          ...money,
          receiptId: receipt.id,
          paymentModeId: mode.id,
          amountPaise: input.amountPaise,
          referenceNo: input.referenceNo,
          receivedBy: actor.userId,
          idempotencyKey: input.idempotencyKey,
        },
      });
      await auditAdmission(tx, actor, IPD_AUDIT.depositCreate, admission);
      return { id: receipt.id, receiptNumber: receipt.receiptNumber };
    });
  }

  /** Everything the printed deposit receipt says. Only a deposit receipt of this branch. */
  async receipt(actor: IpdActor, receiptId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const receipt = await tx.receipt.findFirst({
        where: {
          id: receiptId,
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          admissionId: { not: null },
        },
        include: {
          payments: { include: { paymentMode: { select: { name: true } } } },
          issuer: {
            select: {
              displayName: true,
              // the roles held now, as OPD receipts print them
              roleAssignments: {
                where: { isActive: true },
                select: { role: { select: { name: true } } },
              },
            },
          },
          admission: { include: { patient: { select: { name: true, uhid: true } } } },
        },
      });
      if (!receipt?.admission) return notFound();
      const { admission } = receipt;
      // the line belongs to the admission (the request names the receipt)
      await auditAdmission(tx, actor, IPD_AUDIT.receiptPrint, admission);
      return {
        receiptNumber: receipt.receiptNumber,
        at: receipt.createdAt,
        amountPaise: receipt.totalPaise,
        modes: receipt.payments.map((p) => ({
          name: p.paymentMode.name,
          referenceNo: p.referenceNo,
        })),
        receivedBy: billedByText(receipt.issuer),
        ipNumber: admission.ipNumber,
        patientName: admission.patient.name,
        uhid: admission.patient.uhid,
        attenderName: admission.attenderName,
        attenderRelation: admission.attenderRelation,
      };
    });
  }

  private async receiptNumber(tx: TenantTx, tenantId: string, now: Date): Promise<string> {
    try {
      const number = await this.numbering.allocate({ tenantId, series: 'RECEIPT', tx, now });
      return number.formatted;
    } catch (error) {
      if (error instanceof Error && /^No number_series_settings/.test(error.message)) {
        return conflict('NUMBER_SERIES_NOT_CONFIGURED');
      }
      throw error;
    }
  }
}
