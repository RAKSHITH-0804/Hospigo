/** The doctors of the active branch, as the tally and the visit fees offer them. */
import type { Prisma } from '../../generated/prisma';
import type { IpdActor } from './ipd-actor';

export const branchDoctorWhere = (actor: IpdActor): Prisma.DoctorProfileWhereInput => ({
  tenantId: actor.tenantId,
  active: true,
  user: {
    isActive: true,
    userBranches: { some: { branchId: actor.branchId, isActive: true } },
  },
});
