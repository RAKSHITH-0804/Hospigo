import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { ActivityService } from '../activity/activity.service';
import { clinicalError, ClinicalErrorCode } from '../opd-clinical/opd-clinical.errors';
import { opdError, OpdErrorCode } from '../opd-visits/opd-visit.errors';
import {
  ImagesService,
  imageLimitsView,
  type ImageLimitsView,
  type ImageMeta,
} from '../images/images.service';
import { guardAccount, openGuard, protectedAmong } from '../staff/account-guard';
import { DOCTOR_PROFILE_LIMITS, parseDoctorProfile } from './doctor-profile.rules';

type Actor = { tenantId: string; userId: string };

const PROFILE_INCLUDE = {
  user: {
    select: {
      displayName: true,
      userBranches: {
        where: { isActive: true },
        select: { branch: { select: { name: true } } },
      },
    },
  },
} satisfies Prisma.DoctorProfileInclude;

type ProfileRow = Prisma.DoctorProfileGetPayload<{ include: typeof PROFILE_INCLUDE }>;

export type DoctorProfileView = {
  id: string;
  code: string;
  /** The login name. */
  name: string;
  printedName: string | null;
  /** What prints: the printed name, or the login name when that is empty. */
  printName: string;
  department: string | null;
  qualifications: string | null;
  speciality: string | null;
  registrationNo: string | null;
  active: boolean;
  /** The branches this doctor works in (names), for the Admin list. */
  branches: string[];
  /** The details a prescription needs that are still empty (the reminder). */
  missing: Array<'qualifications' | 'speciality' | 'registrationNo'>;
  /** The current signature or stamp picture, or null. */
  signature: ImageMeta | null;
  /** A Super Admin or an Admin, and the caller is not a Super Admin: details and signature are closed. */
  locked: boolean;
};

type WithLimits = DoctorProfileView & {
  limits: typeof DOCTOR_PROFILE_LIMITS;
  images: ImageLimitsView;
};

export function toProfileView(
  row: ProfileRow,
  signature: ImageMeta | null = null,
  locked = false,
): DoctorProfileView {
  const missing: DoctorProfileView['missing'] = [];
  if (!row.qualifications) missing.push('qualifications');
  if (!row.speciality) missing.push('speciality');
  if (!row.registrationNo) missing.push('registrationNo');
  return {
    id: row.id,
    code: row.code,
    name: row.user.displayName,
    printedName: row.printedName,
    printName: row.printedName ?? row.user.displayName,
    department: row.department,
    qualifications: row.qualifications,
    speciality: row.speciality,
    registrationNo: row.registrationNo,
    active: row.active,
    branches: row.user.userBranches.map((b) => b.branch.name).sort(),
    missing,
    signature,
    locked,
  };
}

const AUDIT = 'DOCTOR_PROFILE_CHANGE';

/**
 * Doctor profile details (Step 7c). A doctor edits their OWN profile (the profile is found from the
 * token's user, never from the request). An Admin lists and corrects doctors: a hospital-wide Admin
 * (SuperAdmin) every doctor of the hospital; a Branch Admin only doctors who work in a branch where
 * they hold the permission. A doctor outside that scope does not exist for the caller (404). The
 * details and signature of a doctor who is a Super Admin or an Admin are changed only by a Super
 * Admin or by the doctor (`account-guard.ts`).
 */
@Injectable()
export class DoctorProfilesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly images: ImagesService,
    private readonly activity: ActivityService,
  ) {}

  async me(actor: Actor): Promise<WithLimits> {
    return this.tenantDb.withTenant((tx) => this.meView(tx, actor));
  }

  private async meView(tx: TenantTx, actor: Actor): Promise<WithLimits> {
    const own = await this.own(tx, actor);
    return {
      ...toProfileView(
        own,
        await this.images.current(tx, actor.tenantId, 'DOCTOR_SIGNATURE', own.id),
      ),
      limits: DOCTOR_PROFILE_LIMITS,
      images: imageLimitsView(),
    };
  }

  async updateMe(actor: Actor, body: unknown): Promise<WithLimits> {
    const input = parseDoctorProfile(body, { allowDepartment: false });
    return this.tenantDb.withTenant(async (tx) => {
      const own = await this.own(tx, actor);
      await tx.doctorProfile.update({ where: { id: own.id }, data: input });
      await this.audit(tx, actor, own.id, Object.keys(input), true);
      return this.meView(tx, actor);
    });
  }

  async list(actor: Actor): Promise<{
    items: DoctorProfileView[];
    limits: typeof DOCTOR_PROFILE_LIMITS;
    images: ImageLimitsView;
    canWrite: boolean;
  }> {
    const scope = await this.scope('opd.doctors.read');
    const writeScope = await this.scope('opd.doctors.write');
    const canWrite = writeScope.wide || writeScope.branches.length > 0;
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.doctorProfile.findMany({
        where: { tenantId: actor.tenantId, ...this.inScope(scope) },
        include: PROFILE_INCLUDE,
        orderBy: [{ code: 'asc' }],
      });
      const pictures = await this.images.currentSignatures(
        tx,
        actor.tenantId,
        rows.map((r) => r.id),
      );
      const closed = await protectedAmong(
        tx,
        actor,
        rows.map((r) => r.userId),
      );
      return {
        items: rows.map((r) => toProfileView(r, pictures.get(r.id) ?? null, closed.has(r.userId))),
        limits: DOCTOR_PROFILE_LIMITS,
        images: imageLimitsView(),
        canWrite,
      };
    });
  }

  async updateByAdmin(actor: Actor, id: string, body: unknown): Promise<DoctorProfileView> {
    const input = parseDoctorProfile(body, { allowDepartment: true });
    const guard = await this.adminGuard(actor, id);
    return this.tenantDb.withTenant(async (tx) => {
      await guard(tx);
      await tx.doctorProfile.update({ where: { id }, data: input });
      await this.audit(tx, actor, id, Object.keys(input), false);
      return this.adminView(tx, actor, id);
    });
  }

  // ------------------------------------------------------------------ signature or stamp picture

  /** A doctor uploads their own signature or stamp (the profile is found from the token). */
  async replaceSignatureMe(actor: Actor, bytes: Buffer | undefined): Promise<WithLimits> {
    const own = await this.tenantDb.withTenant((tx) => this.own(tx, actor));
    await this.images.replace(
      actor,
      { purpose: 'DOCTOR_SIGNATURE', doctorProfileId: own.id },
      bytes,
    );
    return this.me(actor);
  }

  async removeSignatureMe(actor: Actor): Promise<WithLimits> {
    const own = await this.tenantDb.withTenant((tx) => this.own(tx, actor));
    await this.images.removeCurrent(actor, {
      purpose: 'DOCTOR_SIGNATURE',
      doctorProfileId: own.id,
    });
    return this.me(actor);
  }

  /** An Admin uploads for a doctor in their scope (a doctor outside it is 404). */
  async replaceSignatureByAdmin(
    actor: Actor,
    id: string,
    bytes: Buffer | undefined,
  ): Promise<DoctorProfileView> {
    const guard = await this.adminGuard(actor, id);
    // refused before the file is looked at or stored, and again in the transaction that saves it
    await this.tenantDb.withTenant(guard);
    await this.images.replace(
      actor,
      { purpose: 'DOCTOR_SIGNATURE', doctorProfileId: id },
      bytes,
      guard,
    );
    return this.tenantDb.withTenant((tx) => this.adminView(tx, actor, id));
  }

  async removeSignatureByAdmin(actor: Actor, id: string): Promise<DoctorProfileView> {
    const guard = await this.adminGuard(actor, id);
    await this.images.removeCurrent(
      actor,
      { purpose: 'DOCTOR_SIGNATURE', doctorProfileId: id },
      guard,
    );
    return this.tenantDb.withTenant((tx) => this.adminView(tx, actor, id));
  }

  /**
   * The check of an Admin's write on a doctor, to run inside the writing transaction: under the
   * hospital's staff lock, first the rule for protected people, then the branch scope.
   */
  private async adminGuard(actor: Actor, id: string): Promise<(tx: TenantTx) => Promise<void>> {
    const writeScope = await this.scope('opd.doctors.write');
    const readScope = await this.scope('opd.doctors.read');
    const canRead = readScope.wide || readScope.branches.length > 0;
    return async (tx) => {
      const gate = await openGuard(tx, actor, { requireOwnPassword: false });
      const profile = await tx.doctorProfile.findFirst({
        where: { id, tenantId: actor.tenantId },
        select: { userId: true },
      });
      if (!profile) {
        throw opdError(404, OpdErrorCode.SETTINGS_NOT_FOUND);
      }
      const within = async (scope: { wide: boolean; branches: string[] }) =>
        (await tx.doctorProfile.count({
          where: { id, tenantId: actor.tenantId, ...this.inScope(scope) },
        })) > 0;
      const staffCode = await guardAccount(tx, {
        actor,
        gate,
        userId: profile.userId,
        inList: canRead && (await within(readScope)),
        seen: (code) => this.activity.label(code),
      });
      if (!(await within(writeScope))) {
        throw opdError(404, OpdErrorCode.SETTINGS_NOT_FOUND);
      }
      this.activity.label(staffCode);
    };
  }

  private async adminView(tx: TenantTx, actor: Actor, id: string): Promise<DoctorProfileView> {
    return toProfileView(
      await this.byId(tx, actor, id),
      await this.images.current(tx, actor.tenantId, 'DOCTOR_SIGNATURE', id),
    );
  }

  // ---------------------------------------------------------------------------- helpers

  /** Which doctors a permission reaches: everyone (hospital-wide) or doctors of its branches. */
  private async scope(code: string): Promise<{ wide: boolean; branches: string[] }> {
    const wide = (await this.access.hospitalWideBranches(code, 'OPD')).length > 0;
    const branches = wide ? [] : await this.access.permittedBranches(code, 'OPD');
    return { wide, branches };
  }

  private inScope(scope: { wide: boolean; branches: string[] }): Prisma.DoctorProfileWhereInput {
    if (scope.wide) {
      return {};
    }
    return {
      user: {
        userBranches: { some: { isActive: true, branchId: { in: scope.branches } } },
      },
    };
  }

  private async own(tx: TenantTx, actor: Actor): Promise<ProfileRow> {
    const row = await tx.doctorProfile.findFirst({
      where: { tenantId: actor.tenantId, userId: actor.userId, active: true },
      include: PROFILE_INCLUDE,
    });
    if (!row) {
      throw clinicalError(403, ClinicalErrorCode.DOCTOR_PROFILE_REQUIRED);
    }
    return row;
  }

  private async byId(tx: TenantTx, actor: Actor, id: string): Promise<ProfileRow> {
    return tx.doctorProfile.findFirstOrThrow({
      where: { id, tenantId: actor.tenantId },
      include: PROFILE_INCLUDE,
    });
  }

  /** The audit trail keeps which fields changed, never what was typed. */
  private async audit(
    tx: TenantTx,
    actor: Actor,
    doctorProfileId: string,
    changed: string[],
    self: boolean,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: AUDIT,
        entityType: 'doctor_profiles',
        entityId: doctorProfileId,
        reason: self ? 'Doctor updated their own profile' : 'Admin corrected a doctor profile',
        metadata: { changed, self },
      },
    });
  }
}
