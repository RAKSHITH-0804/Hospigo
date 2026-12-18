import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { HqPrismaService } from '../../database/hq-prisma.service';
import {
  ACTIVITY_ACTION_TYPES,
  ACTIVITY_MODULES,
  ACTIVITY_RESULTS,
} from '../activity/activity.config';
import { encodeCursor, parseActivityQuery } from '../activity/activity-query';
import { HqPermissionsService } from './hq-permissions.service';
import { HqScopeService } from './hq-scope.service';

type FeedRow = {
  id: string;
  created_at: Date;
  tenant_id: string;
  actor_name: string | null;
  actor_role: string | null;
  module: string | null;
  action: string;
  action_type: string;
  result: string;
  status_code: number | null;
  entity_type: string;
  source: string;
};

/** The roles HQ can filter by: the system roles of a hospital and of HQ (custom role names belong to the hospital). */
const HQ_FILTER_ROLES = [
  { code: 'SUPER_ADMIN', name: 'Super Admin' },
  { code: 'BRANCH_ADMIN', name: 'Admin' },
  { code: 'HQ_ADMIN', name: 'HQ Admin' },
  { code: 'HQ_STAFF', name: 'HQ Staff' },
] as const;

/**
 * The HQ activity log: every hospital's lines (through hq_activity_feed, which can only return who, which hospital,
 * module, action, kind, result and time) together with HQ's own lines (hq_activity_log), newest first. HQ never
 * receives a patient name, a UHID, a bill number, an amount, a record label, a reason or metadata: the function's
 * database role cannot read them, and this service never selects them from HQ's own table either.
 */
@Injectable()
export class HqActivityService {
  constructor(
    private readonly hq: HqPrismaService,
    private readonly perms: HqPermissionsService,
    private readonly scope: HqScopeService,
  ) {}

  async filters(hqUserId: string) {
    await this.perms.require(hqUserId, 'hq.activity.read');
    const hospitals = await this.scope.hospitals(hqUserId);
    return {
      modules: ACTIVITY_MODULES,
      actionTypes: ACTIVITY_ACTION_TYPES,
      results: ACTIVITY_RESULTS,
      hospitals: hospitals.map((h) => ({ id: h.id, name: h.name })),
      users: [] as Array<{ id: string; name: string }>,
      roles: HQ_FILTER_ROLES,
    };
  }

  async list(hqUserId: string, raw: Record<string, unknown>) {
    await this.perms.require(hqUserId, 'hq.activity.read');
    const { filters, cursor, size } = parseActivityQuery(raw, { hospital: true });
    const visible = await this.scope.hospitals(hqUserId);
    const names = new Map(visible.map((h) => [h.id, h.name]));
    // the hospitals this person may look at; a chosen hospital can only narrow them
    const allowed = filters.hospital
      ? visible.filter((h) => h.id === filters.hospital).map((h) => h.id)
      : visible.map((h) => h.id);
    const zone = 'Asia/Kolkata';
    const from = filters.from ? dayStart(filters.from, zone) : null;
    const to = filters.to ? dayStart(nextDay(filters.to), zone) : null;

    const [hospitalRows, hqRows] = await Promise.all([
      this.hospitalLines(allowed, filters, from, to, cursor, size + 1),
      this.hqLines(allowed, filters, from, to, cursor, size + 1),
    ]);

    const merged = [...hospitalRows, ...hqRows]
      .sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, size + 1);
    const page = merged.slice(0, size);
    const last = page.at(-1);
    return {
      items: page.map((r) => ({
        id: r.id,
        at: r.at.toISOString(),
        actorName: r.actorName,
        actorRole: r.actorRole,
        hospital: r.tenantId ? (names.get(r.tenantId) ?? null) : null,
        module: r.module,
        action: r.action,
        actionType: r.actionType,
        result: r.result,
        statusCode: r.statusCode,
        entityType: r.entityType,
      })),
      nextCursor: merged.length > size && last ? encodeCursor(last.at, last.id) : null,
    };
  }

  private async hospitalLines(
    allowed: string[],
    filters: ReturnType<typeof parseActivityQuery>['filters'],
    from: Date | null,
    to: Date | null,
    cursor: { at: Date; id: string } | null,
    limit: number,
  ) {
    if (allowed.length === 0) {
      return [];
    }
    const rows = await this.hq.$queryRaw<FeedRow[]>(Prisma.sql`
      SELECT * FROM hq_activity_feed(
        ${allowed}::text[], ${filters.user ?? null}, ${filters.role ?? null}, ${filters.module ?? null},
        ${filters.type ?? null}, ${filters.result ?? null}, ${from}::timestamptz, ${to}::timestamptz,
        ${filters.q ?? null}, ${cursor?.at ?? null}::timestamptz, ${cursor?.id ?? null}, ${limit}::integer
      )`);
    return rows.map((r) => ({
      id: r.id,
      at: r.created_at,
      tenantId: r.tenant_id,
      actorName: r.actor_name,
      actorRole: r.actor_role,
      module: r.module,
      action: r.action,
      actionType: r.action_type,
      result: r.result,
      statusCode: r.status_code,
      entityType: r.entity_type,
    }));
  }

  private async hqLines(
    allowed: string[],
    filters: ReturnType<typeof parseActivityQuery>['filters'],
    from: Date | null,
    to: Date | null,
    cursor: { at: Date; id: string } | null,
    limit: number,
  ) {
    // a line about a hospital only with that hospital's scope (and the chosen one); HQ's own lines have no hospital
    const and: Prisma.HqActivityLogWhereInput[] = [
      filters.hospital
        ? { tenantId: filters.hospital }
        : { OR: [{ tenantId: null }, { tenantId: { in: allowed } }] },
    ];
    if (filters.user) and.push({ actorName: { contains: filters.user, mode: 'insensitive' } });
    if (filters.role) and.push({ actorRole: { contains: filters.role } });
    if (filters.module) and.push({ module: filters.module });
    if (filters.type) and.push({ actionType: filters.type });
    if (filters.result) and.push({ result: filters.result });
    if (from) and.push({ createdAt: { gte: from } });
    if (to) and.push({ createdAt: { lt: to } });
    if (filters.q) {
      and.push({
        OR: [
          { actorName: { contains: filters.q, mode: 'insensitive' } },
          { action: { contains: filters.q, mode: 'insensitive' } },
        ],
      });
    }
    if (cursor) {
      and.push({
        OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }],
      });
    }
    // only the columns that are safe to show; detail (the free JSON) is never selected
    const rows = await this.hq.hqActivityLog.findMany({
      where: { AND: and },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: {
        id: true,
        createdAt: true,
        tenantId: true,
        actorName: true,
        actorRole: true,
        module: true,
        action: true,
        actionType: true,
        result: true,
        statusCode: true,
        entityType: true,
      },
    });
    return rows.map((r) => ({
      id: r.id,
      at: r.createdAt,
      // a line about a hospital is shown with that hospital; the rest are HQ's own
      tenantId: r.tenantId,
      actorName: r.actorName,
      actorRole: r.actorRole,
      module: r.module,
      action: r.action,
      actionType: r.actionType ?? 'OTHER',
      result: r.result,
      statusCode: r.statusCode,
      entityType: r.entityType,
    }));
  }
}

function nextDay(day: string): string {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

/** HQ days are India days (HQ_MONITOR_TIMEZONE is India only, as for the monitoring counts). */
function dayStart(day: string, zone: string): Date {
  // Asia/Kolkata has no daylight saving: a fixed +05:30
  if (zone !== 'Asia/Kolkata') {
    throw new Error('HQ days are India days');
  }
  return new Date(`${day}T00:00:00+05:30`);
}
