import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { openAdmissionOf } from '../../database/open-admission';
import { TenantDb } from '../../database/tenant-db';
import { OPD_SETTINGS_DEFAULTS } from '../opd-masters/opd-settings.defaults';
import { localDate } from '../opd-visits/opd-visits.service';
import {
  RADIOLOGY_AUDIT,
  RADIOLOGY_CONFIG as C,
  RADIOLOGY_RECEPTION_MAX_SCANS,
} from '../radiology-core/radiology.config';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { conflict, invalid, notFound } from '../radiology-core/radiology-errors';

export type ReceptionOrderInput = {
  patientId: string;
  chargeItemIds: string[];
  referredByDoctorProfileId: string | null;
  emergency: boolean;
  idempotencyKey: string;
};

const KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

/** Parse the body: only the fields below are read, everything else is ignored. */
export function parseReceptionOrder(body: unknown): ReceptionOrderInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const text = (v: unknown): string | null => (typeof v === 'string' ? v.trim() : null);
  const patientId = text(b.patientId);
  if (!patientId || !C.idPattern.test(patientId)) {
    return invalid('patientId', 'REQUIRED');
  }
  const ids = b.chargeItemIds;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > RADIOLOGY_RECEPTION_MAX_SCANS) {
    return invalid('chargeItemIds', 'BAD_LIST');
  }
  const chargeItemIds = ids.map((x) => (typeof x === 'string' ? x.trim() : ''));
  if (
    chargeItemIds.some((x) => !C.idPattern.test(x)) ||
    new Set(chargeItemIds).size !== ids.length
  ) {
    return invalid('chargeItemIds', 'BAD_LIST');
  }
  const doctor = b.referredByDoctorProfileId;
  let referredBy: string | null = null;
  if (doctor !== undefined && doctor !== null && doctor !== '') {
    referredBy = text(doctor);
    if (!referredBy || !C.idPattern.test(referredBy)) {
      return invalid('referredByDoctorProfileId', 'BAD_ID');
    }
  }
  // walkIn is optional; when sent it must agree with the doctor (a walk-in has no doctor)
  if (b.walkIn !== undefined && typeof b.walkIn !== 'boolean') {
    return invalid('walkIn', 'BAD_VALUE');
  }
  if (b.walkIn === true && referredBy) {
    return invalid('walkIn', 'WALK_IN_HAS_NO_DOCTOR');
  }
  if (b.walkIn === false && !referredBy) {
    return invalid('referredByDoctorProfileId', 'REQUIRED');
  }
  if (b.emergency !== undefined && typeof b.emergency !== 'boolean') {
    return invalid('emergency', 'BAD_VALUE');
  }
  const key = text(b.idempotencyKey);
  if (!key || !KEY_PATTERN.test(key)) {
    return invalid('idempotencyKey', 'REQUIRED');
  }
  return {
    patientId,
    chargeItemIds,
    referredByDoctorProfileId: referredBy,
    emergency: b.emergency === true,
    idempotencyKey: key,
  };
}

/**
 * Radiology: a scan raised at the reception WITHOUT a consultation (the patient comes on another day, or an emergency).
 * The scan sits on a visit of type SCAN_ORDER: no token, no consultation bill, never queued, written already COMPLETED
 * (the database checks all of this). The orders are the OPD investigation orders, so the normal combined bill, the
 * receipt, the ledger, the study and the refund rules apply unchanged. The hospital, branch and user come from the token.
 */
@Injectable()
export class RadiologyReceptionOrdersService {
  constructor(
    private readonly tenantDb: TenantDb,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(actor: RadiologyActor, body: unknown) {
    const input = parseReceptionOrder(body);
    try {
      return await this.createOnce(actor, input);
    } catch (error) {
      // two clicks at the same moment: the second one meets the unique key and answers from the first one's rows
      const e = error as { code?: string; cause?: { code?: string } } | null;
      if (e?.code === 'P2002' || e?.code === '23505' || e?.cause?.code === '23505') {
        return this.createOnce(actor, input);
      }
      throw error;
    }
  }

  private async createOnce(actor: RadiologyActor, input: ReceptionOrderInput) {
    return this.tenantDb.withTenant(async (tx) => {
      // a repeated click: same key, same answer (a key reused for another order is refused)
      const done = await tx.radiologyReceptionOrder.findFirst({
        where: { tenantId: actor.tenantId, idempotencyKey: input.idempotencyKey },
        include: {
          visit: {
            select: { patientId: true, investigationOrders: { select: { chargeItemId: true } } },
          },
        },
      });
      if (done) {
        const same =
          done.branchId === actor.branchId &&
          done.visit.patientId === input.patientId &&
          done.referredByDoctorProfileId === input.referredByDoctorProfileId &&
          done.emergency === input.emergency &&
          done.visit.investigationOrders.length === input.chargeItemIds.length &&
          done.visit.investigationOrders.every((o) => input.chargeItemIds.includes(o.chargeItemId));
        return same ? { replayed: true, visitId: done.visitId } : conflict('KEY_REUSED');
      }

      const patient = await tx.patient.findFirst({
        where: { id: input.patientId, tenantId: actor.tenantId, isActive: true },
        select: { id: true },
      });
      if (!patient) {
        return notFound();
      }
      // an admitted patient's scan is ordered from the inpatient file, or it would be charged twice
      const scope = { tenantId: actor.tenantId, branchId: actor.branchId };
      if (await openAdmissionOf(tx, { ...scope, patientId: patient.id })) {
        return conflict('PATIENT_ADMITTED');
      }
      if (input.referredByDoctorProfileId) {
        const doctor = await tx.doctorProfile.findFirst({
          where: { id: input.referredByDoctorProfileId, tenantId: actor.tenantId, active: true },
          select: { id: true },
        });
        if (!doctor) {
          return invalid('referredByDoctorProfileId', 'NOT_FOUND');
        }
      }
      // only active scans of a kind that Indigo switched on for this hospital
      const enabled = new Set(
        (
          await tx.radiologyHospitalModality.findMany({
            where: { tenantId: actor.tenantId, isActive: true },
            select: { modality: true },
          })
        ).map((m) => m.modality),
      );
      const items = await tx.chargeItem.findMany({
        where: {
          tenantId: actor.tenantId,
          id: { in: input.chargeItemIds },
          kind: 'INVESTIGATION',
          category: 'RADIOLOGY',
          active: true,
        },
        select: { id: true, code: true, name: true, modality: true },
      });
      if (
        items.length !== input.chargeItemIds.length ||
        items.some((i) => !i.modality || !enabled.has(i.modality))
      ) {
        return invalid('chargeItemIds', 'SCAN_NOT_AVAILABLE');
      }

      const settings = await tx.opdSettings.findUnique({ where: { tenantId: actor.tenantId } });
      const today = localDate(
        this.clock.now(),
        settings?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone,
      );
      const now = this.clock.now();
      const visit = await tx.opdVisit.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          patientId: patient.id,
          doctorProfileId: input.referredByDoctorProfileId,
          visitType: 'SCAN_ORDER',
          visitDate: today,
          status: 'COMPLETED',
          completedAt: now,
          createdBy: actor.userId,
        },
      });
      for (const item of items) {
        await tx.investigationOrder.create({
          data: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            visitId: visit.id,
            doctorProfileId: input.referredByDoctorProfileId,
            chargeItemId: item.id,
            codeSnapshot: item.code,
            nameSnapshot: item.name,
            orderedBy: actor.userId,
          },
        });
      }
      await tx.radiologyReceptionOrder.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          visitId: visit.id,
          referredByDoctorProfileId: input.referredByDoctorProfileId,
          walkIn: input.referredByDoctorProfileId === null,
          emergency: input.emergency,
          idempotencyKey: input.idempotencyKey,
          createdBy: actor.userId,
        },
      });
      // field names and counts only: no patient values, no scan names
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: RADIOLOGY_AUDIT.receptionOrder,
          entityType: 'opd_visit',
          entityId: visit.id,
          metadata: {
            scans: items.length,
            walkIn: input.referredByDoctorProfileId === null,
            emergency: input.emergency,
          },
        },
      });
      return { replayed: false, visitId: visit.id };
    });
  }
}
