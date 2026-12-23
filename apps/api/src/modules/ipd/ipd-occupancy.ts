import { Injectable } from '@nestjs/common';
import type { IpdAdmissionStatus, Prisma } from '../../generated/prisma';
import type { TenantTx } from '../../database/tenant-db';

/** An admission in one of these states is over: the patient is not in the hospital through it. */
export const OVER_STATUSES = ['DISCHARGED', 'CANCELLED'] satisfies IpdAdmissionStatus[];

export type BedScope = { categoryId: string } | { wardId: string } | { bedId: string };

/**
 * What patients have to do with beds, wards and categories. Setup asks here before it removes,
 * deactivates or changes. Bed history is never deleted, so "ever" means any assignment row.
 */
@Injectable()
export class IpdOccupancy {
  private where(tenantId: string, scope: BedScope): Prisma.IpdBedAssignmentWhereInput {
    if ('bedId' in scope) return { tenantId, bedId: scope.bedId };
    if ('wardId' in scope) return { tenantId, bed: { wardId: scope.wardId } };
    // a patient was there under this category, or in a ward that is in it now
    return {
      tenantId,
      OR: [{ categoryId: scope.categoryId }, { bed: { ward: { categoryId: scope.categoryId } } }],
    };
  }

  /** True when any patient was ever in a bed of this scope: it can then only be made inactive. */
  async hasHadPatient(tx: TenantTx, tenantId: string, scope: BedScope): Promise<boolean> {
    const found = await tx.ipdBedAssignment.findFirst({
      where: this.where(tenantId, scope),
      select: { id: true },
    });
    return found !== null;
  }

  /** The genders (patient codes) of the people in a bed of this scope right now. */
  async currentGenders(
    tx: TenantTx,
    tenantId: string,
    scope: BedScope,
  ): Promise<Array<string | null>> {
    const open = await tx.ipdBedAssignment.findMany({
      where: { ...this.where(tenantId, scope), toAt: null },
      select: { admission: { select: { patient: { select: { gender: true } } } } },
    });
    return open.map((a) => a.admission.patient.gender);
  }
}
