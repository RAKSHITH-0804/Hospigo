import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';
import { requireContext } from '../../common/request-context';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import {
  ACTIVITY_ACTION_TYPES,
  ACTIVITY_MODULES,
  ACTIVITY_RESULTS,
  actionTypeOf,
} from './activity.config';
import { dayStartInZone, encodeCursor, nextDay, parseActivityQuery } from './activity-query';
import { pickCodes } from './refusal-codes';

/** The permission that opens the hospital's activity log. The Super Admin and the Admin hold it by their system roles. */
export const ACTIVITY_READ = 'audit.read';

/**
 * The hospital's own activity log. A Super Admin (the permission on every branch) sees the whole hospital;
 * an Admin sees only the lines of the branches in their scope. A line holds who, where, what, which record
 * (a UHID or a bill number) and whether it worked, never clinical content: the content is not stored.
 */
/** "POST /ipd/admissions/:id/cancel" of a line the central log wrote; nothing for a line a feature wrote itself. */
function routeOf(metadata: unknown): { route?: string } {
  const meta = metadata as { method?: unknown; route?: unknown } | null;
  return typeof meta?.method === 'string' && typeof meta.route === 'string'
    ? { route: `${meta.method} ${meta.route}` }
    : {};
}

/** A fixed code that adds to a line's own words; never anything that was typed. */
function noteOf(action: string, metadata: unknown): { note?: string } {
  const meta = metadata as { promoted?: unknown; newPassword?: unknown } | null;
  if (action !== 'STAFF_CHANGE' || meta?.promoted !== true) return {};
  return {
    note: meta.newPassword === false ? 'PROMOTED_PASSWORD_KEPT' : 'PROMOTED_NEW_PASSWORD',
  };
}

@Injectable()
export class ActivityQueryService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
  ) {}

  private async scope(): Promise<{ wholeHospital: boolean; branches: string[] }> {
    const wide = await this.access.hospitalWideBranches(ACTIVITY_READ);
    if (wide.length > 0) {
      return { wholeHospital: true, branches: wide };
    }
    return { wholeHospital: false, branches: await this.access.permittedBranches(ACTIVITY_READ) };
  }

  async filters() {
    const scope = await this.scope();
    const { tenantId } = requireContext();
    const [branches, users, roles] = await this.tenantDb.withTenant(async (tx) => [
      await tx.branch.findMany({
        where: { tenantId: tenantId!, id: { in: scope.branches } },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      await tx.user.findMany({
        where: {
          tenantId: tenantId!,
          // an Admin lists only the people who work in the branches they may look at
          ...(scope.wholeHospital
            ? {}
            : { userBranches: { some: { branchId: { in: scope.branches } } } }),
        },
        select: { id: true, displayName: true },
        orderBy: { displayName: 'asc' },
        take: 1000,
      }),
      await tx.role.findMany({
        where: { tenantId: tenantId!, isActive: true },
        select: { code: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    return {
      scope: scope.wholeHospital ? 'HOSPITAL' : 'BRANCHES',
      modules: ACTIVITY_MODULES,
      actionTypes: ACTIVITY_ACTION_TYPES,
      results: ACTIVITY_RESULTS,
      branches,
      users: users.map((u) => ({ id: u.id, name: u.displayName })),
      roles,
    };
  }

  async list(raw: Record<string, unknown>) {
    const { filters, cursor, size } = parseActivityQuery(raw, { hospital: false });
    const scope = await this.scope();
    const { tenantId } = requireContext();
    const where: Prisma.AuditLogWhereInput[] = [{ tenantId: tenantId! }];

    // the branches this person may look at; a branch filter can only narrow them
    const allowed = scope.branches;
    if (filters.branch) {
      where.push({ branchId: allowed.includes(filters.branch) ? filters.branch : '-none-' });
    } else if (!scope.wholeHospital) {
      where.push({ branchId: { in: allowed } });
    }
    if (filters.user) where.push({ actorUserId: filters.user });
    if (filters.role) where.push({ actorRole: { contains: filters.role } });
    if (filters.module) where.push({ module: filters.module });
    if (filters.type) where.push({ actionType: filters.type });
    if (filters.result) where.push({ result: filters.result });
    if (filters.q) {
      where.push({
        OR: [
          { actorName: { contains: filters.q, mode: 'insensitive' } },
          { action: { contains: filters.q, mode: 'insensitive' } },
          { entityLabel: { contains: filters.q, mode: 'insensitive' } },
          { entityType: { contains: filters.q, mode: 'insensitive' } },
        ],
      });
    }
    if (cursor) {
      where.push({
        OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }],
      });
    }

    return this.tenantDb.withTenant(async (tx) => {
      const zone =
        (await tx.opdSettings.findFirst({ select: { timezone: true } }))?.timezone ??
        'Asia/Kolkata';
      if (filters.from) {
        where.push({ createdAt: { gte: dayStartInZone(filters.from, zone) } });
      }
      if (filters.to) {
        where.push({ createdAt: { lt: dayStartInZone(nextDay(filters.to), zone) } });
      }
      const rows = await tx.auditLog.findMany({
        where: { AND: where },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: size + 1,
        select: {
          id: true,
          createdAt: true,
          actorName: true,
          actorRole: true,
          branchId: true,
          module: true,
          action: true,
          actionType: true,
          result: true,
          statusCode: true,
          entityType: true,
          entityLabel: true,
          source: true,
          metadata: true,
        },
      });
      const page = rows.slice(0, size);
      const branchIds = [...new Set(page.flatMap((r) => (r.branchId ? [r.branchId] : [])))];
      const branches = await tx.branch.findMany({
        where: { id: { in: branchIds } },
        select: { id: true, name: true },
      });
      const branchName = new Map(branches.map((b) => [b.id, b.name]));
      const last = page.at(-1);
      return {
        scope: scope.wholeHospital ? 'HOSPITAL' : 'BRANCHES',
        items: page.map((r) => ({
          id: r.id,
          at: r.createdAt.toISOString(),
          actorName: r.actorName,
          actorRole: r.actorRole,
          branch: r.branchId ? (branchName.get(r.branchId) ?? null) : null,
          module: r.module,
          action: r.action,
          // lines written before the activity log have no kind: it is worked out from the words of the action
          actionType: r.actionType ?? actionTypeOf(r.action),
          result: r.result,
          statusCode: r.statusCode,
          entityType: r.entityType,
          entityLabel: r.entityLabel,
          // what was asked and, for a refused one, why: the route's fixed words and codes, nothing else
          ...routeOf(r.metadata),
          ...noteOf(r.action, r.metadata),
          ...(r.result === 'FAILURE' ? pickCodes(r.metadata, 'errorCode') : {}),
        })),
        nextCursor: rows.length > size && last ? encodeCursor(last.createdAt, last.id) : null,
      };
    });
  }
}
