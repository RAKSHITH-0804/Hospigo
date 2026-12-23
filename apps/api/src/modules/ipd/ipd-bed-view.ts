/** The bed of a stay as lists and screens name it. */
import type { Prisma } from '../../generated/prisma';

export const BED_INCLUDE = {
  category: { select: { name: true } },
  bed: {
    include: {
      ward: { include: { beds: { where: { removedAt: null }, select: { id: true } } } },
    },
  },
} satisfies Prisma.IpdBedAssignmentInclude;

type AssignmentRow = Prisma.IpdBedAssignmentGetPayload<{ include: typeof BED_INCLUDE }>;

export const bedView = (a: AssignmentRow) => ({
  bedId: a.bedId,
  wardName: a.bed.ward.name,
  bedNo: a.bed.bedNo,
  bedsInWard: a.bed.ward.beds.length,
  categoryName: a.category.name,
});
