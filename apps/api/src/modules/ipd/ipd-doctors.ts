/**
 * The doctors Inpatient can name: a staff doctor of the branch, or an outside ("visiting") doctor of the
 * hospital's own list. An IPD row names exactly one of the two; the API speaks of one "doctor id".
 */
import type { TenantTx } from '../../database/tenant-db';
import type { Prisma } from '../../generated/prisma';
import type { IpdActor } from './ipd-actor';
import { VISITING_PERMISSION_CODE, VISITING_SUFFIX } from './ipd.config';

export const branchDoctorWhere = (actor: IpdActor): Prisma.DoctorProfileWhereInput => ({
  tenantId: actor.tenantId,
  active: true,
  user: {
    isActive: true,
    userBranches: { some: { branchId: actor.branchId, isActive: true } },
  },
});

/** What names the doctor of a row, staff or outside. */
export const DOCTOR_NAMES = {
  doctor: { include: { user: { select: { displayName: true } } } },
  visitingDoctor: { select: { name: true } },
} as const;

type Staff = { printedName: string | null; user: { displayName: string } };

export const visitingName = (name: string): string => `${name}${VISITING_SUFFIX}`;
export const staffName = (d: Staff): string => d.printedName ?? d.user.displayName;

export function doctorNameOf(row: {
  doctor: Staff | null;
  visitingDoctor: { name: string } | null;
}): string {
  if (row.visitingDoctor) return visitingName(row.visitingDoctor.name);
  return row.doctor ? staffName(row.doctor) : '';
}

/** The one "which doctor" key of a row: the ids of the two tables never collide. */
export const doctorKey = (row: {
  doctorProfileId: string | null;
  visitingDoctorId: string | null;
}): string => row.doctorProfileId ?? row.visitingDoctorId ?? '';

export type DoctorColumns =
  | { doctorProfileId: string; visitingDoctorId: null }
  | { doctorProfileId: null; visitingDoctorId: string };

/** A doctor who may be chosen in this branch: a working staff doctor of it, or an active outside doctor. */
export async function findDoctor(
  tx: TenantTx,
  actor: IpdActor,
  id: string,
): Promise<DoctorColumns | null> {
  const staff = await tx.doctorProfile.findFirst({
    where: { ...branchDoctorWhere(actor), id },
    select: { id: true },
  });
  if (staff) return { doctorProfileId: staff.id, visitingDoctorId: null };
  const outside = await tx.ipdVisitingDoctor.findFirst({
    where: { id, tenantId: actor.tenantId, active: true },
    select: { id: true },
  });
  return outside ? { doctorProfileId: null, visitingDoctorId: outside.id } : null;
}

/**
 * The outside doctor this login is linked to now, or null for everyone else. `active` is false when that
 * doctor is switched off: the login then reads nothing.
 */
export async function linkedVisiting(tx: TenantTx, actor: IpdActor) {
  const link = await tx.ipdVisitingLogin.findFirst({
    where: { tenantId: actor.tenantId, userId: actor.userId, active: true },
    select: { visitingDoctorId: true, visitingDoctor: { select: { active: true } } },
  });
  return link ? { id: link.visitingDoctorId, active: link.visitingDoctor.active } : null;
}

/** A role that holds the signing code and nothing else. */
const onlyVisiting = (codes: string[]) =>
  codes.length === 1 && codes[0] === VISITING_PERMISSION_CODE;

/**
 * Of these users, those whose ONLY role is one that holds only the signing code. An Admin holds that code
 * too, so the code alone proves nothing.
 */
export async function soleVisitingRoleUsers(
  tx: TenantTx,
  tenantId: string,
  userIds?: string[],
): Promise<Set<string>> {
  const assignments = await tx.roleAssignment.findMany({
    where: {
      tenantId,
      ...(userIds ? { userId: { in: userIds } } : {}),
      isActive: true,
      role: { isActive: true },
    },
    select: {
      userId: true,
      role: {
        select: {
          permissions: {
            where: { isActive: true, permission: { isActive: true } },
            select: { permission: { select: { code: true } } },
          },
        },
      },
    },
  });
  const roles = new Map<string, boolean[]>();
  for (const a of assignments) {
    const list = roles.get(a.userId) ?? [];
    list.push(onlyVisiting(a.role.permissions.map((p) => p.permission.code)));
    roles.set(a.userId, list);
  }
  return new Set([...roles].filter(([, list]) => list.length === 1 && list[0]).map(([id]) => id));
}

/**
 * Of these outside doctors, those who can sign in this branch now: active, with an active linked login that
 * works in the branch and holds only the visiting role.
 */
export async function visitingSigners(
  tx: TenantTx,
  actor: IpdActor,
  ids?: string[],
): Promise<Set<string>> {
  if (ids && ids.length === 0) return new Set();
  const links = await tx.ipdVisitingLogin.findMany({
    where: {
      tenantId: actor.tenantId,
      active: true,
      ...(ids ? { visitingDoctorId: { in: ids } } : {}),
      visitingDoctor: { active: true },
      user: {
        isActive: true,
        userBranches: { some: { branchId: actor.branchId, isActive: true } },
      },
    },
    select: { visitingDoctorId: true, userId: true },
  });
  if (links.length === 0) return new Set();
  const sole = await soleVisitingRoleUsers(
    tx,
    actor.tenantId,
    links.map((l) => l.userId),
  );
  return new Set(links.filter((l) => sole.has(l.userId)).map((l) => l.visitingDoctorId));
}
