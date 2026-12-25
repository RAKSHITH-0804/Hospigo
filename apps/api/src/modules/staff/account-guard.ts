/**
 * Who may change whom: the one place (docs/security/protect-super-admin-plan.md).
 *
 * The level of a person comes from the ROLES they hold, read inside the writing transaction, never
 * from "covers every branch". Every write route of /staff and /roles, and every doctor screen write
 * about another person, goes through this file:
 *
 * - P: only a Super Admin changes a Super Admin or an Admin (the person themselves only as today).
 * - G: only a Super Admin gives, takes or edits an Admin-level role.
 * - O: nobody changes their own email here; it is done in My profile, with the emailed code.
 * - L: one other active Super Admin must remain, counted under the hospital's lock.
 * - K: unused sign-in links are cancelled and sessions ended when a password or address changes.
 *
 * Writes of one hospital's staff and roles are done one at a time (`openGuard` takes the lock), so a
 * role read here cannot change before the write.
 */
import { UnauthorizedException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { getContext } from '../../common/request-context';
import type { TenantTx } from '../../database/tenant-db';
import { opdError, OpdErrorCode } from '../opd-visits/opd-visit.errors';
import { BRANCH_ADMIN_ROLE_CODE, SUPER_ADMIN_ROLE_CODE } from './staff.config';

export type PersonLevel = 'SUPER_ADMIN' | 'ADMIN' | 'STAFF';

/** A role that holds one of these is an Admin, whatever its name: with it a person manages accounts or roles. */
export const ADMIN_LEVEL_PERMISSION_CODES: readonly string[] = ['user.write', 'role.write'];

const RANK: Record<PersonLevel, number> = { STAFF: 0, ADMIN: 1, SUPER_ADMIN: 2 };

export const isHigherLevel = (after: PersonLevel, before: PersonLevel): boolean =>
  RANK[after] > RANK[before];

export function levelOfRole(code: string, permissionCodes: readonly string[]): PersonLevel {
  if (code === SUPER_ADMIN_ROLE_CODE) return 'SUPER_ADMIN';
  if (code === BRANCH_ADMIN_ROLE_CODE) return 'ADMIN';
  return holdsAdminCode(permissionCodes) ? 'ADMIN' : 'STAFF';
}

export const highestLevel = (levels: readonly PersonLevel[]): PersonLevel =>
  levels.reduce<PersonLevel>((top, l) => (isHigherLevel(l, top) ? l : top), 'STAFF');

export const holdsAdminCode = (permissionCodes: readonly string[]): boolean =>
  permissionCodes.some((c) => ADMIN_LEVEL_PERMISSION_CODES.includes(c));

export const USER_INCLUDE = {
  userBranches: {
    where: { isActive: true },
    include: { branch: { select: { id: true, name: true } } },
  },
  roleAssignments: {
    where: { isActive: true },
    include: {
      role: {
        select: {
          id: true,
          code: true,
          name: true,
          isSystem: true,
          permissions: {
            where: { isActive: true },
            select: { permission: { select: { code: true } } },
          },
        },
      },
      branches: { where: { isActive: true }, select: { branchId: true } },
    },
  },
  doctorProfiles: { select: { id: true, code: true, active: true } },
} satisfies Prisma.UserInclude;

export type UserRow = Prisma.UserGetPayload<{ include: typeof USER_INCLUDE }>;

/** A person's level, from the roles they hold (also while they are switched off). */
export function levelOfUser(row: UserRow): PersonLevel {
  return highestLevel(
    row.roleAssignments.map((a) =>
      levelOfRole(
        a.role.code,
        a.role.permissions.map((p) => p.permission.code),
      ),
    ),
  );
}

export type Actor = { tenantId: string; userId: string };
export type Scope = { wide: boolean; branchIds: string[] };

export type Gate = { actorIsSuperAdmin: boolean };

export async function isSuperAdmin(tx: TenantTx, actor: Actor): Promise<boolean> {
  const mine = await tx.roleAssignment.findFirst({
    where: {
      tenantId: actor.tenantId,
      userId: actor.userId,
      isActive: true,
      scopeType: 'HOSPITAL',
      role: { code: SUPER_ADMIN_ROLE_CODE },
      user: { isActive: true },
    },
    select: { id: true },
  });
  return mine !== null;
}

/**
 * A person with no password of their own: invited, or just promoted. They cannot sign in, so a token
 * that names them is left over from before, and must not change accounts.
 */
export const hasNoPasswordOfTheirOwn = (user: {
  passwordChangedAt: Date | null;
  mustChangePassword: boolean;
}): boolean => user.passwordChangedAt === null && user.mustChangePassword;

/** Writes of one hospital's staff and roles run one at a time (held to the end of the transaction). */
export async function lockStaff(tx: TenantTx, tenantId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`staff|${tenantId}`}, 0))`;
}

/**
 * The start of every write on staff or roles: take the hospital's staff lock (held to the end of the
 * transaction), then read who the caller is. Two writes at once run one after the other.
 *
 * `requireOwnPassword` is off only for the doctor screens: the token's number below already ends
 * what a promoted person signed in before.
 */
export async function openGuard(
  tx: TenantTx,
  actor: Actor,
  { requireOwnPassword = true }: { requireOwnPassword?: boolean } = {},
): Promise<Gate> {
  await lockStaff(tx, actor.tenantId);
  const me = await tx.user.findFirst({
    where: { id: actor.userId, tenantId: actor.tenantId },
    select: { passwordChangedAt: true, mustChangePassword: true, tokenVersion: true },
  });
  if (!me || (requireOwnPassword && hasNoPasswordOfTheirOwn(me))) throw new UnauthorizedException();
  // read under the lock: a write that waited while the caller was promoted does not go on
  const made = getContext()?.tokenVersion;
  if (made !== undefined && made !== me.tokenVersion) throw new UnauthorizedException();
  return { actorIsSuperAdmin: await isSuperAdmin(tx, actor) };
}

// ---------------------------------------------------------------------------- K: links and sessions

/**
 * Held by the mail job while it writes a sign-in link, by every write of a password or of one's own
 * address, and by the staff writes that cancel links: a link is either written before (and
 * cancelled) or after. It locks no row. Take it BEFORE the person's row: a link being used holds it
 * and then saves that row, so the other order deadlocks.
 */
export async function lockLinks(tx: TenantTx, tenantId: string, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`links|${tenantId}|${userId}`}, 0))`;
}

/** Every unused activation and reset link of the person stops working. */
export async function cancelUnusedLinks(
  tx: TenantTx,
  tenantId: string,
  userId: string,
): Promise<void> {
  await tx.authActionToken.updateMany({
    where: { tenantId, userId, usedAt: null },
    data: { usedAt: new Date() },
  });
}

/** Ends the person's refresh sessions; `keepFamilyId` is the one the caller is signed in with. */
export async function endSessions(
  tx: TenantTx,
  tenantId: string,
  userId: string,
  keepFamilyId?: string,
): Promise<void> {
  await tx.authSession.updateMany({
    where: {
      tenantId,
      userId,
      revokedAt: null,
      ...(keepFamilyId ? { familyId: { not: keepFamilyId } } : {}),
    },
    data: { revokedAt: new Date() },
  });
}

/** Ends everything signed in: the number goes up (access tokens) and the sessions are revoked. */
export async function signOut(tx: TenantTx, tenantId: string, userId: string): Promise<void> {
  await tx.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
  await endSessions(tx, tenantId, userId);
}

/** The same for many people at once (a role edit): two writes, however many hold the role. */
export async function signOutAll(
  tx: TenantTx,
  tenantId: string,
  userIds: readonly string[],
): Promise<void> {
  if (userIds.length === 0) return;
  const ids = { in: [...userIds] };
  await tx.user.updateMany({
    where: { tenantId, id: ids },
    data: { tokenVersion: { increment: 1 } },
  });
  await tx.authSession.updateMany({
    where: { tenantId, userId: ids, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** P: is this person closed to the caller because of what they are? */
export function isProtectedFrom(row: UserRow, actor: Actor, actorIsSuperAdmin: boolean): boolean {
  return !actorIsSuperAdmin && row.id !== actor.userId && levelOfUser(row) !== 'STAFF';
}

/** May the caller change this person by branches? Everyone for a hospital-wide Admin; else only a person of own branches only. */
export function inBranchScope(row: UserRow, scope: Scope): boolean {
  if (scope.wide) return true;
  if (row.roleAssignments.some((a) => a.scopeType === 'HOSPITAL')) return false;
  return (
    row.userBranches.length > 0 &&
    row.userBranches.every((b) => scope.branchIds.includes(b.branchId))
  );
}

const inList = (row: UserRow, read: Scope): boolean =>
  read.wide || row.userBranches.some((b) => read.branchIds.includes(b.branchId));

const conflict = (reason: string) => opdError(409, OpdErrorCode.STAFF_CONFLICT, { reason });
const notFound = () => opdError(404, OpdErrorCode.SETTINGS_NOT_FOUND);

async function holdPerson(tx: TenantTx, tenantId: string, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM users WHERE tenant_id = ${tenantId} AND id = ${id} FOR UPDATE`;
}

const protectedReason = (level: PersonLevel): string =>
  level === 'SUPER_ADMIN' ? 'SUPER_ADMIN_PROTECTED' : 'ADMIN_PROTECTED';

/**
 * P for a write about a person that is not on /staff (the doctor's printed details and signature).
 * Call after `openGuard`. `inList` says whether the caller can see the person there; if not, they
 * stay "not found". The caller still checks its own write scope after this. Returns the staff code,
 * for the activity log of an allowed write.
 */
export async function guardAccount(
  tx: TenantTx,
  input: {
    actor: Actor;
    gate: Gate;
    userId: string;
    inList: boolean;
    seen: (staffCode: string) => void;
  },
): Promise<string> {
  const { actor, gate, userId, inList: visible, seen } = input;
  // no lock on the person's row: every change of a level holds the hospital's staff lock already, and
  // the doctor's own save (profile row, then an audit line naming them) would deadlock with it
  const row = await tx.user.findFirst({
    where: { id: userId, tenantId: actor.tenantId },
    include: USER_INCLUDE,
  });
  if (!row) throw notFound();
  if (isProtectedFrom(row, actor, gate.actorIsSuperAdmin)) {
    if (!visible) throw notFound();
    seen(row.code);
    throw conflict(protectedReason(levelOfUser(row)));
  }
  return row.code;
}

/** The people among these whom only a Super Admin changes (for the buttons of a list). */
export async function protectedAmong(
  tx: TenantTx,
  actor: Actor,
  userIds: readonly string[],
): Promise<Set<string>> {
  if (await isSuperAdmin(tx, actor)) return new Set();
  const rows = await tx.user.findMany({
    where: { tenantId: actor.tenantId, id: { in: [...userIds] } },
    include: USER_INCLUDE,
  });
  return new Set(rows.filter((row) => isProtectedFrom(row, actor, false)).map((row) => row.id));
}

/**
 * G: only a Super Admin creates, edits or switches a role that holds an Admin code, before or after
 * the change (so nobody can strip the code to make a protected person ordinary).
 */
export function guardRoleChange(
  gate: Gate,
  before: readonly string[],
  after: readonly string[] = before,
): void {
  if (gate.actorIsSuperAdmin) return;
  if (holdsAdminCode(before)) throw conflict('ADMIN_ROLE_PROTECTED');
  if (holdsAdminCode(after)) throw conflict('ONLY_SUPER_ADMIN_MAKES_ADMIN');
}

/** The holders of a role who are ordinary now: they are raised if the role gets an Admin code. */
export async function ordinaryHolders(
  tx: TenantTx,
  tenantId: string,
  roleId: string,
): Promise<string[]> {
  const rows = await tx.user.findMany({
    where: { tenantId, roleAssignments: { some: { roleId, isActive: true } } },
    include: USER_INCLUDE,
    orderBy: { id: 'asc' },
  });
  return rows.filter((row) => levelOfUser(row) === 'STAFF').map((row) => row.id);
}

/**
 * The person a write is about, or the refusal. A protected person the caller can see in their list is
 * refused by name of the rule, also where the branch scope alone would say "not found"; anyone the
 * caller cannot see stays "not found". `seen` receives the staff code of a person the caller may know
 * about, for the Record column of the activity log.
 */
export async function guardTarget(
  tx: TenantTx,
  input: {
    actor: Actor;
    id: string;
    gate: Gate;
    writeScope: Scope;
    readScope: Scope;
    seen: (staffCode: string) => void;
  },
): Promise<UserRow> {
  const { actor, id, gate, writeScope, readScope, seen } = input;
  // the person's own row too: a change from elsewhere (My profile, the mail job) waits
  await holdPerson(tx, actor.tenantId, id);
  const row = await tx.user.findFirst({
    // an Indigo user cannot be opened, changed, switched off or given roles by hospital users
    where: { id, tenantId: actor.tenantId, indigoHqUserId: null },
    include: USER_INCLUDE,
  });
  if (!row) throw notFound();
  if (isProtectedFrom(row, actor, gate.actorIsSuperAdmin)) {
    if (!inList(row, readScope)) throw notFound();
    seen(row.code);
    throw conflict(protectedReason(levelOfUser(row)));
  }
  if (!inBranchScope(row, writeScope)) throw notFound();
  seen(row.code);
  return row;
}

/** G: only a Super Admin gives an Admin-level role. Unknown ids are left for the normal checks. */
export async function guardRoles(
  tx: TenantTx,
  actor: Actor,
  gate: Gate,
  roleIds: readonly string[],
): Promise<void> {
  if (gate.actorIsSuperAdmin) return;
  const roles = await tx.role.findMany({
    where: { tenantId: actor.tenantId, id: { in: [...roleIds] } },
    select: {
      code: true,
      permissions: {
        where: { isActive: true },
        select: { permission: { select: { code: true } } },
      },
    },
  });
  const levels = roles.map((r) =>
    levelOfRole(
      r.code,
      r.permissions.map((p) => p.permission.code),
    ),
  );
  if (highestLevel(levels) !== 'STAFF') throw conflict('ONLY_SUPER_ADMIN_MAKES_ADMIN');
}

/** O: your own email address is changed in My profile only. */
export function guardOwnEmail(isYou: boolean, emailChanged: boolean): void {
  if (isYou && emailChanged) throw conflict('OWN_EMAIL_IN_PROFILE');
}

/**
 * L: at least one OTHER Super Admin must remain who can actually sign in: switched on, has set a
 * password of their own, and works in an active branch. Call only inside `openGuard`'s transaction.
 */
export async function requireAnotherSuperAdmin(
  tx: TenantTx,
  tenantId: string,
  exceptUserId: string,
): Promise<void> {
  const others = await tx.user.count({
    where: {
      tenantId,
      isActive: true,
      indigoHqUserId: null,
      passwordChangedAt: { not: null },
      NOT: { id: exceptUserId },
      userBranches: { some: { isActive: true, branch: { isActive: true } } },
      roleAssignments: {
        some: { isActive: true, scopeType: 'HOSPITAL', role: { code: SUPER_ADMIN_ROLE_CODE } },
      },
    },
  });
  if (others < 1) throw conflict('LAST_SUPER_ADMIN');
}
