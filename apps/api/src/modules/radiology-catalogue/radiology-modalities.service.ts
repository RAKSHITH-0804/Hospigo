import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { runWithContext } from '../../common/request-context';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import {
  RADIOLOGY_MODALITY_CODES,
  type RadiologyModalityCode,
} from '../radiology-core/radiology.config';
import type { RadiologyActor } from '../radiology-core/radiology-actor';

/**
 * The kinds of scan Indigo (HQ) has switched on for a hospital. The hospital admin adds scans only inside the
 * kinds that are on. Nothing here is branch based: it is a hospital-wide setting, read through the token's hospital.
 */
@Injectable()
export class RadiologyModalitiesService {
  constructor(private readonly tenantDb: TenantDb) {}

  /** The codes that are switched on, inside the caller's own transaction. */
  async enabledIn(tx: TenantTx, tenantId: string): Promise<Set<string>> {
    const rows = await tx.radiologyHospitalModality.findMany({
      where: { tenantId, isActive: true },
      select: { modality: true },
    });
    return new Set(rows.map((r) => r.modality));
  }

  /** Every kind with a flag, for the hospital screens. */
  async list(actor: RadiologyActor) {
    return this.listForHospital(actor.tenantId);
  }

  /** The same list for ONE hospital, read through that hospital's own database door (Indigo console). */
  async listForHospital(tenantId: string) {
    return runWithContext(
      { tenantId, userId: null, kind: 'HOSPITAL', activeBranchId: null, requestId: randomUUID() },
      () =>
        this.tenantDb.withTenant(async (tx) => {
          const on = await this.enabledIn(tx, tenantId);
          return {
            modalities: RADIOLOGY_MODALITY_CODES.map((code) => ({ code, enabled: on.has(code) })),
          };
        }),
    );
  }

  /**
   * Indigo sets the whole list for ONE hospital: the codes given are on, every other kind is off. Called by the
   * Indigo console service (which has already checked the HQ permission and that the hospital is visible).
   */
  async replaceForHospital(
    tenantId: string,
    hqUserId: string,
    wanted: readonly RadiologyModalityCode[],
  ): Promise<{ before: string[]; after: string[] }> {
    return runWithContext(
      {
        tenantId,
        userId: null,
        kind: 'HOSPITAL',
        activeBranchId: null,
        requestId: randomUUID(),
      },
      () =>
        this.tenantDb.withTenant(async (tx) => {
          const before = [...(await this.enabledIn(tx, tenantId))].sort();
          for (const modality of RADIOLOGY_MODALITY_CODES) {
            const on = wanted.includes(modality);
            await tx.radiologyHospitalModality.upsert({
              where: { tenantId_modality: { tenantId, modality } },
              create: { tenantId, modality, isActive: on, changedBy: hqUserId },
              update: { isActive: on, changedBy: hqUserId },
            });
          }
          return { before, after: [...wanted].sort() };
        }),
    );
  }
}
