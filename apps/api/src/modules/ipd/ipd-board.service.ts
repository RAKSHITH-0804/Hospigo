import { Injectable } from '@nestjs/common';
import { TenantDb } from '../../database/tenant-db';
import type { IpdActor } from './ipd-actor';

export type BedStatus = 'AVAILABLE';

/** The bed board of the active branch: wards in use with their beds. Patients arrive with admissions. */
@Injectable()
export class IpdBoardService {
  constructor(private readonly tenantDb: TenantDb) {}

  async board(actor: IpdActor) {
    const where = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      isActive: true,
      removedAt: null,
    };
    return this.tenantDb.withTenant(async (tx) => {
      const wards = await tx.ipdWard.findMany({
        where,
        include: {
          category: true,
          beds: { where: { isActive: true, removedAt: null }, orderBy: { bedNo: 'asc' } },
        },
      });
      wards.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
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
          beds: w.beds.map((b) => ({
            id: b.id,
            bedNo: b.bedNo,
            status: 'AVAILABLE' as BedStatus,
          })),
        })),
      };
    });
  }
}
