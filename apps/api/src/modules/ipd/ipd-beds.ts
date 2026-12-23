import type { TenantTx } from '../../database/tenant-db';
import type { IpdActor } from './ipd-actor';
import { notBefore } from './ipd-admission.rules';
import { conflict, notFound } from './ipd-errors';

/** The gender a ward accepts, as the patient record writes it; null = anyone. */
const ONLY: Record<string, string | null> = { ANYONE: null, MALE_ONLY: 'M', FEMALE_ONLY: 'F' };

/**
 * Take a bed for a patient inside the caller's transaction. The ward row and then the bed row are locked
 * (setup takes the same order), so two people asking for one bed wait for each other and the second one
 * sees it taken. The partial unique index on open assignments is the last line of defence.
 */
export async function takeBed(
  tx: TenantTx,
  actor: IpdActor,
  request: { bedId: string; gender: string | null; from: Date; now: Date },
): Promise<{ categoryId: string; from: Date }> {
  const scope = { tenantId: actor.tenantId, branchId: actor.branchId, removedAt: null };
  const bed = await tx.ipdBed.findFirst({ where: { id: request.bedId, ...scope } });
  if (!bed) return notFound();
  const stamp = { updatedAt: request.now };
  await tx.ipdWard.updateMany({ where: { id: bed.wardId, ...scope }, data: stamp });
  await tx.ipdBed.updateMany({ where: { id: bed.id, ...scope }, data: stamp });
  // read again after the locks: what was true before them may have changed
  const fresh = await tx.ipdBed.findFirst({
    where: { id: bed.id, ...scope },
    include: { ward: true },
  });
  if (!fresh) return notFound();
  if (!fresh.isActive || !fresh.ward.isActive || fresh.ward.removedAt) {
    return conflict('BED_SWITCHED_OFF');
  }
  if (fresh.cleaningSince) return conflict('BED_BEING_CLEANED');
  const only = ONLY[fresh.ward.gender];
  if (only && request.gender !== only) {
    return conflict(only === 'M' ? 'MALE_ONLY_WARD' : 'FEMALE_ONLY_WARD');
  }
  const open = await tx.ipdBedAssignment.findFirst({
    where: { tenantId: actor.tenantId, bedId: bed.id, toAt: null },
    select: { id: true },
  });
  if (open) return conflict('BED_TAKEN');
  // a date in the past must not overlap the person who was there before; a cancelled admission
  // was entered in error, so nobody was there
  const last = await tx.ipdBedAssignment.findFirst({
    where: {
      tenantId: actor.tenantId,
      bedId: bed.id,
      toAt: { not: null },
      admission: { status: { not: 'CANCELLED' } },
    },
    orderBy: { toAt: 'desc' },
    select: { toAt: true },
  });
  const from = last?.toAt ? notBefore(request.from, last.toAt) : request.from;
  if (last?.toAt && from < last.toAt) return conflict('BED_NOT_FREE_THEN');
  return { categoryId: fresh.ward.categoryId, from };
}
