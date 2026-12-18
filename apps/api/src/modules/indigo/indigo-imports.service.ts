import { ForbiddenException, HttpException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { runWithContext } from '../../common/request-context';
import { HqPrismaService } from '../../database/hq-prisma.service';
import { TenantDb } from '../../database/tenant-db';
import { IMPORT_HQ_TYPES } from '../imports/import.config';
import { ImportsService, type ImportActor } from '../imports/imports.service';
import { StaffCredentialVault } from '../imports/staff-credentials.vault';
import { HqPermissionsService } from './hq-permissions.service';
import { HqScopeService } from './hq-scope.service';

type Door = {
  hospitalId: string;
  branchId: string;
  ownerUserId: string;
  person: { id: string; name: string; role: 'HQ_ADMIN' | 'HQ_STAFF' };
};

/**
 * Indigo uploads MASTER data for a hospital (staff, doctors, doctor fees, tests, scans, medicines, suppliers): the same
 * Excel engine as the hospital's own upload screen, run through the hospital's own database door (the "tenant door").
 *   * HQ never gets a grant on the import tables and never reads a patient: the door is a hospital transaction
 *     (hospigo_app with the hospital set), the lists are an explicit allow-list in code, and the people who see the
 *     preview see master rows only.
 *   * Every batch, line and price version carries the real HQ person: the batch has created_by_hq_user_id, the
 *     hospital's log line and HQ's log line name them. The hospital's "technical owner" (its first active Super Admin)
 *     is used ONLY for the author column of a price row, which needs a hospital user (the same rule as HQ print).
 */
@Injectable()
export class IndigoImportsService {
  constructor(
    private readonly hq: HqPrismaService,
    private readonly tenantDb: TenantDb,
    private readonly perms: HqPermissionsService,
    private readonly scope: HqScopeService,
    private readonly imports: ImportsService,
    private readonly vault: StaffCredentialVault,
  ) {}

  /** Checks the HQ permission and the hospital in scope, then finds the technical owner and the main branch. */
  private async door(hqUserId: string, hospitalId: string): Promise<Door> {
    await this.perms.require(hqUserId, 'hq.upload');
    const visible = await this.scope.hospitals(hqUserId);
    if (!visible.some((h) => h.id === hospitalId)) {
      throw new ForbiddenException();
    }
    const person = await this.hq.hqUser.findUnique({
      where: { id: hqUserId },
      select: { id: true, displayName: true, indigoRole: true, isActive: true },
    });
    if (!person?.isActive) {
      throw new ForbiddenException();
    }
    const admins = await this.hq.$queryRaw<
      Array<{ id: string; is_active: boolean }>
    >`SELECT id, is_active FROM hq_list_superadmins(${hospitalId})`;
    const admin = admins.find((a) => a.is_active);
    const main = await this.hq.branch.findFirst({
      where: { tenantId: hospitalId, isActive: true },
      orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
      select: { id: true },
    });
    if (!admin || !main) {
      throw new HttpException(
        { statusCode: 409, code: 'INDIGO_CONFLICT', field: 'superAdmin', reason: 'NONE' },
        409,
      );
    }
    return {
      hospitalId,
      branchId: main.id,
      ownerUserId: admin.id,
      person: {
        id: person.id,
        name: person.displayName,
        role: person.indigoRole === 'EMPLOYEE' ? 'HQ_STAFF' : 'HQ_ADMIN',
      },
    };
  }

  private inHospital<T>(door: Door, fn: (actor: ImportActor) => Promise<T>): Promise<T> {
    const actor: ImportActor = { tenantId: door.hospitalId, userId: null, branchId: door.branchId };
    return runWithContext(
      {
        tenantId: door.hospitalId,
        userId: null,
        kind: 'HOSPITAL',
        activeBranchId: door.branchId,
        requestId: randomUUID(),
        activityModule: 'HQ',
        hqActor: { ...door.person, ownerUserId: door.ownerUserId },
      },
      () => fn(actor),
    );
  }

  /** The lists HQ may upload, and what the hospital already holds of each (counts only), for the order shown on screen. */
  async readiness(hqUserId: string, hospitalId: string) {
    const door = await this.door(hqUserId, hospitalId);
    return this.inHospital(door, () =>
      this.tenantDb.withTenant(async (tx) => {
        const [staff, doctors, doctorFees, tests, scans, medicines, suppliers, modules] =
          await Promise.all([
            tx.user.count({ where: { tenantId: hospitalId, isActive: true } }),
            tx.doctorProfile.count({ where: { tenantId: hospitalId } }),
            tx.doctorFee.count({ where: { tenantId: hospitalId } }),
            tx.chargeItem.count({
              where: { tenantId: hospitalId, active: true, category: { not: 'RADIOLOGY' } },
            }),
            tx.chargeItem.count({
              where: { tenantId: hospitalId, active: true, category: 'RADIOLOGY' },
            }),
            tx.medicine.count({ where: { tenantId: hospitalId } }),
            tx.pharmacySupplier.count({ where: { tenantId: hospitalId } }),
            tx.hospitalModuleSubscription.findMany({
              where: { tenantId: hospitalId, isActive: true },
              select: { module: { select: { code: true } } },
            }),
          ]);
        return {
          types: [...IMPORT_HQ_TYPES],
          counts: { staff, doctors, doctorFees, tests, scans, medicines, suppliers },
          modules: modules.map((m) => m.module.code),
        };
      }),
    );
  }

  async template(hqUserId: string, hospitalId: string, type: string): Promise<Buffer> {
    const door = await this.door(hqUserId, hospitalId);
    return this.inHospital(door, (actor) => this.imports.template(actor, type));
  }

  async upload(
    hqUserId: string,
    hospitalId: string,
    type: string,
    file: { buffer?: Buffer; originalname?: string } | undefined,
  ) {
    const door = await this.door(hqUserId, hospitalId);
    return this.inHospital(door, (actor) => this.imports.upload(actor, type, file));
  }

  async list(hqUserId: string, hospitalId: string, query: { page: number; pageSize: number }) {
    const door = await this.door(hqUserId, hospitalId);
    return this.inHospital(door, (actor) => this.imports.list(actor, query));
  }

  async one(hqUserId: string, hospitalId: string, batchId: string) {
    const door = await this.door(hqUserId, hospitalId);
    return this.inHospital(door, (actor) => this.imports.getBatch(actor, batchId));
  }

  async rows(
    hqUserId: string,
    hospitalId: string,
    batchId: string,
    query: { status?: 'EXCEPTION' | 'VALID' | 'POSTED'; page: number; pageSize: number },
  ) {
    const door = await this.door(hqUserId, hospitalId);
    return this.inHospital(door, (actor) => this.imports.rows(actor, batchId, query));
  }

  async approve(hqUserId: string, hospitalId: string, batchId: string) {
    const door = await this.door(hqUserId, hospitalId);
    return this.inHospital(door, (actor) => this.imports.approve(actor, batchId));
  }

  async post(hqUserId: string, hospitalId: string, batchId: string) {
    const door = await this.door(hqUserId, hospitalId);
    return this.inHospital(door, (actor) => this.imports.post(actor, batchId));
  }

  /**
   * The one-time passwords of an uploaded staff list, handed over ONCE to the Indigo person who made the upload.
   * A second ask, another person, or a late ask gets 410 Gone: the passwords are not kept anywhere to ask again.
   */
  async credentials(hqUserId: string, hospitalId: string, batchId: string) {
    const door = await this.door(hqUserId, hospitalId);
    const batch = await this.inHospital(door, (actor) => this.imports.getBatch(actor, batchId));
    if (batch.type !== 'STAFF') {
      throw new HttpException({ statusCode: 404, code: 'NOT_FOUND' }, 404);
    }
    const items = this.vault.take(hospitalId, batchId, hqUserId);
    if (!items) {
      throw new HttpException({ statusCode: 410, code: 'CREDENTIALS_GONE' }, 410);
    }
    return { items };
  }

  async cancel(hqUserId: string, hospitalId: string, batchId: string) {
    const door = await this.door(hqUserId, hospitalId);
    return this.inHospital(door, (actor) => this.imports.cancel(actor, batchId));
  }
}
