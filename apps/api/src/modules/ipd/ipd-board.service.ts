import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import type { IpdActor } from './ipd-actor';
import { alertedAdmissions } from './ipd-alert';
import { hospitalZone } from './ipd-bring-up-to-date';
import { IPD_MODULE, IPD_PERMISSIONS } from './ipd.config';
import { OVER_STATUSES } from './ipd-occupancy';

export type BedStatus = 'AVAILABLE' | 'OCCUPIED' | 'CLEANING';

/**
 * The bed board of the active branch: wards in use with their beds. Who is in them and who waits is
 * shown only to someone who may also read admissions (the board permission alone says free or taken).
 */
@Injectable()
export class IpdBoardService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async board(actor: IpdActor) {
    const branch = { tenantId: actor.tenantId, branchId: actor.branchId };
    const where = { ...branch, isActive: true, removedAt: null };
    const names = await this.access.can(IPD_PERMISSIONS.admissionsRead, actor.branchId, IPD_MODULE);
    // the bill alert mark says something about money: only for who may see charges
    const money =
      names && (await this.access.can(IPD_PERMISSIONS.chargesRead, actor.branchId, IPD_MODULE));
    return this.tenantDb.withTenant(async (tx) => {
      const [wards, waiting] = await Promise.all([
        tx.ipdWard.findMany({
          where,
          include: {
            category: true,
            beds: {
              where: { isActive: true, removedAt: null },
              orderBy: { bedNo: 'asc' },
              include: {
                assignments: {
                  where: { toAt: null },
                  include: { admission: { include: { patient: true } } },
                },
              },
            },
          },
        }),
        tx.ipdAdmission.findMany({
          where: {
            ...branch,
            status: { notIn: [...OVER_STATUSES] },
            assignments: { none: { toAt: null } },
          },
          include: { patient: true },
          orderBy: { effectiveAdmittedAt: 'asc' },
        }),
      ]);
      wards.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      const alerted = money
        ? await alertedAdmissions(
            tx,
            actor,
            [
              ...wards.flatMap((w) =>
                w.beds.flatMap((b) => b.assignments.map((a) => a.admissionId)),
              ),
              ...waiting.map((a) => a.id),
            ],
            this.clock.now(),
            await hospitalZone(tx, actor.tenantId),
          )
        : null;
      const categories = new Map(wards.map((w) => [w.category.id, w.category.name]));
      return {
        categories: [...categories]
          .map(([id, name]) => ({ id, name }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        wards: wards.map((w) => ({
          id: w.id,
          name: w.name,
          categoryId: w.categoryId,
          categoryName: w.category.name,
          gender: w.gender,
          beds: w.beds.map((b) => {
            const admission = b.assignments[0]?.admission;
            const status: BedStatus = admission
              ? 'OCCUPIED'
              : b.cleaningSince
                ? 'CLEANING'
                : 'AVAILABLE';
            return {
              id: b.id,
              bedNo: b.bedNo,
              status,
              occupant:
                admission && names
                  ? {
                      admissionId: admission.id,
                      ipNumber: admission.ipNumber,
                      name: admission.patient.name,
                      // for "day N" on the bed; with the name, so only for who may read admissions
                      admittedAt: admission.correctedAdmittedAt ?? admission.admittedAt,
                      ...(alerted ? { billAlert: alerted.has(admission.id) } : {}),
                    }
                  : null,
            };
          }),
        })),
        waiting: (names ? waiting : []).map((a) => ({
          admissionId: a.id,
          ipNumber: a.ipNumber,
          name: a.patient.name,
          uhid: a.patient.uhid,
          gender: a.patient.gender,
          admittedAt: a.correctedAdmittedAt ?? a.admittedAt,
          ...(alerted ? { billAlert: alerted.has(a.id) } : {}),
        })),
      };
    });
  }
}
