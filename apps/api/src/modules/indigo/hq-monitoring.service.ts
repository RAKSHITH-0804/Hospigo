import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { ForbiddenException, HttpException, Injectable, Logger } from '@nestjs/common';
import * as argon2 from 'argon2';
import { getContext, runWithContext } from '../../common/request-context';
import { HqPrismaService } from '../../database/hq-prisma.service';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { HealthService } from '../health/health.service';
import { cancelUnusedLinks, lockLinks, lockStaff } from '../staff/account-guard';
import { HqPermissionsService } from './hq-permissions.service';
import { HqScopeService } from './hq-scope.service';

/** Where "today" is counted for the monitoring numbers (a hospital day), unless the environment says otherwise. */
const MONITOR_TIMEZONE = process.env.HQ_MONITOR_TIMEZONE || 'Asia/Kolkata';
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const PASSWORD_LENGTH = 14;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function invalid(field: string, reason: string): never {
  throw new HttpException({ statusCode: 400, code: 'INDIGO_INVALID', field, reason }, 400);
}
function temporaryPassword(): string {
  let out = '';
  for (let i = 0; i < PASSWORD_LENGTH - 3; i += 1) {
    out += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
  }
  return `${out}a7K`;
}

/**
 * Phase 2.2: what HQ may see of a hospital without entering it. Counts and dates only (visits, active
 * users, last activity): no patient name and no money. The numbers come from one SECURITY DEFINER
 * function that only reads counts; HQ Staff see only the hospitals assigned to them.
 */
@Injectable()
export class HqMonitoringService {
  private readonly logger = new Logger(HqMonitoringService.name);

  constructor(
    private readonly hq: HqPrismaService,
    private readonly access: HqScopeService,
    private readonly perms: HqPermissionsService,
    private readonly health: HealthService,
    private readonly tenantDb: TenantDb,
  ) {}

  private today(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: MONITOR_TIMEZONE }).format(new Date());
  }

  async counts(hqUserId: string) {
    await this.perms.require(hqUserId, 'hq.monitor');
    const visible = await this.access.hospitals(hqUserId);
    const ids = new Set(visible.map((h) => h.id));
    const rows = await this.hq.$queryRaw<
      Array<{
        tenant_id: string;
        visits_today: number;
        visits_7d: number;
        visits_30d: number;
        active_users_30d: number;
        last_activity: Date | null;
      }>
    >`SELECT * FROM hq_hospital_counts(${this.today()}::date)`;
    return {
      items: rows
        .filter((r) => ids.has(r.tenant_id))
        .map((r) => ({
          hospitalId: r.tenant_id,
          visitsToday: r.visits_today,
          visits7d: r.visits_7d,
          visits30d: r.visits_30d,
          activeUsers30d: r.active_users_30d,
          lastActivity: r.last_activity ? r.last_activity.toISOString() : null,
        })),
    };
  }

  /** One system status for the HQ home: API, database, storage and migrations. */
  async systemHealth(hqUserId: string) {
    await this.perms.require(hqUserId, 'hq.monitor');
    const d = await this.health.getDetails();
    return {
      status: d.status,
      checkedAt: d.checkedAt,
      api: 'up' as const,
      database: d.services.postgres.status,
      storage: d.services.storage.status,
      migrations: d.migrations.status,
    };
  }

  private async scoped(hqUserId: string, hospitalId: string): Promise<void> {
    const visible = await this.access.hospitals(hqUserId);
    if (!visible.some((h) => h.id === hospitalId)) {
      throw new ForbiddenException();
    }
  }

  /** The Super Admin accounts of a hospital (name, email, last sign-in): no way into the hospital. */
  async superAdmins(hqUserId: string, hospitalId: string) {
    await this.perms.require(hqUserId, 'hq.hospitals.view');
    await this.scoped(hqUserId, hospitalId);
    const rows = await this.hq.$queryRaw<
      Array<{
        id: string;
        email: string;
        display_name: string;
        is_active: boolean;
        last_login_at: Date | null;
      }>
    >`SELECT * FROM hq_list_superadmins(${hospitalId})`;
    return {
      items: rows.map((r) => ({
        id: r.id,
        email: r.email,
        displayName: r.display_name,
        isActive: r.is_active,
        lastLoginAt: r.last_login_at ? r.last_login_at.toISOString() : null,
      })),
    };
  }

  /**
   * The Super Admin and the Admin accounts of a hospital (name, email, role, status, last sign-in): no way into the hospital,
   * no patient data. One read-only database function; the hospital must be one this HQ person may see.
   */
  async hospitalAdmins(hqUserId: string, hospitalId: string) {
    await this.perms.require(hqUserId, 'hq.hospitals.view');
    const visible = (await this.access.hospitals(hqUserId)).map((h) => h.id);
    if (!visible.includes(hospitalId)) {
      throw new ForbiddenException();
    }
    const rows = await this.hq.$queryRaw<
      Array<{
        id: string;
        email: string;
        display_name: string;
        role_code: string;
        is_active: boolean;
        last_login_at: Date | null;
      }>
    >`SELECT * FROM hq_list_hospital_admins(${hospitalId}, ${visible}::text[])`;
    // a person who holds both roles is one line, as Super Admin (the rows come with the Super Admins first)
    const once = rows.filter((r, i) => rows.findIndex((x) => x.id === r.id) === i);
    return {
      items: once.map((r) => ({
        id: r.id,
        email: r.email,
        displayName: r.display_name,
        role: r.role_code === 'SUPER_ADMIN' ? ('SUPER_ADMIN' as const) : ('ADMIN' as const),
        isActive: r.is_active,
        lastLoginAt: r.last_login_at ? r.last_login_at.toISOString() : null,
      })),
    };
  }

  /** The first Super Admin of a hospital that has none (the database refuses a second one). */
  async createSuperAdmin(hqUserId: string, hospitalId: string, body: unknown) {
    await this.perms.require(hqUserId, 'hq.superadmin.reset');
    await this.scoped(hqUserId, hospitalId);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      invalid('body', 'REQUIRED');
    }
    const b = body as Record<string, unknown>;
    for (const key of Object.keys(b)) {
      if (!['name', 'email'].includes(key)) {
        invalid(key, 'UNKNOWN_FIELD');
      }
    }
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    if (!name || name.length > 120) {
      invalid('name', 'INVALID');
    }
    if (!EMAIL.test(email) || email.length > 200) {
      invalid('email', 'INVALID');
    }
    const password = temporaryPassword();
    const hash = await argon2.hash(password, { type: argon2.argon2id });
    const code = `SA-${randomBytes(3).toString('hex').toUpperCase()}`;
    try {
      await this.hq
        .$queryRaw`SELECT hq_create_first_superadmin(${hospitalId}, ${code}, ${email}, ${name}, ${hash})`;
    } catch {
      throw new HttpException(
        { statusCode: 409, code: 'INDIGO_CONFLICT', field: 'superAdmin', reason: 'NOT_POSSIBLE' },
        409,
      );
    }
    await this.perms.activity(hqUserId, hospitalId, 'HQ_SUPERADMIN_CREATE', 'user', null, {});
    return { email, temporaryPassword: password };
  }

  /**
   * A one-time password for one Super Admin of the hospital (the old sessions and links end); shown
   * once. The HQ login cannot touch links, so they are cancelled through the hospital's own door
   * first: if that fails, nothing is reset. The mail job waits until the reset is done, and a
   * refused reset (not a Super Admin) takes the cancellation back. If the reset is saved and that
   * transaction then fails (timed out, not committed), the links are cancelled once more.
   */
  async resetSuperAdmin(hqUserId: string, hospitalId: string, userId: string) {
    await this.perms.require(hqUserId, 'hq.superadmin.reset');
    await this.scoped(hqUserId, hospitalId);
    const password = temporaryPassword();
    const hash = await argon2.hash(password, { type: argon2.argon2id });
    const cancelLinks = async (tx: TenantTx) => {
      await lockLinks(tx, hospitalId, userId);
      await cancelUnusedLinks(tx, hospitalId, userId);
    };
    let saved = false;
    await runWithContext(
      {
        tenantId: hospitalId,
        userId: null,
        kind: 'HOSPITAL',
        activeBranchId: null,
        requestId: getContext()?.requestId ?? randomUUID(),
      },
      async () => {
        try {
          await this.tenantDb.withTenant(async (tx) => {
            // no staff write or mail job runs beside this: the reset is on another connection, so
            // the database could not see a circle of two waits
            await lockStaff(tx, hospitalId);
            await cancelLinks(tx);
            const rows = await this.hq.$queryRaw<
              Array<{ ok: boolean }>
            >`SELECT hq_reset_superadmin(${hospitalId}, ${userId}, ${hash}) AS ok`;
            if (!rows[0]?.ok) {
              throw new ForbiddenException();
            }
            saved = true;
          });
        } catch (error) {
          if (!saved) throw error;
          // the new password stands on its own connection, the cancelling was rolled back
          this.logger.warn(`Links cancelled again after a reset: ${(error as Error).message}`);
          await this.tenantDb.withTenant(cancelLinks);
        }
      },
    );
    await this.perms.activity(hqUserId, hospitalId, 'HQ_SUPERADMIN_RESET', 'user', userId, {});
    return { temporaryPassword: password };
  }
}
