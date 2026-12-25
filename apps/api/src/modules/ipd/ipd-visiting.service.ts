/**
 * The hospital's list of outside doctors and their logins. Adding one happens on the admission
 * (IpdAdmissionsService); here they are switched off or on, and linked to a login. Linking hands someone the
 * right to create charges, so only a Super Admin does it, and only to a login whose one role holds only the
 * signing code.
 */
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { isSuperAdmin } from '../staff/account-guard';
import type { IpdActor } from './ipd-actor';
import { soleVisitingRoleUsers, visitingSigners } from './ipd-doctors';
import { conflict, isUniqueViolation, notFound } from './ipd-errors';
import { parseActive, parseLink, parseUnlink } from './ipd-visiting.rules';
import { IPD_AUDIT, IPD_PERMISSIONS } from './ipd.config';

@Injectable()
export class IpdVisitingService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** A shared record is changed only by who sets up Inpatient in every branch. */
  private async hospitalWide(): Promise<boolean> {
    return (await this.access.hospitalWideBranches(IPD_PERMISSIONS.setupWrite)).length > 0;
  }

  /** Super Admin only: the two permissions across the hospital, and the Super Admin role itself. */
  private async mayLink(tx: TenantTx, actor: IpdActor): Promise<boolean> {
    const [setup, roles] = await Promise.all([
      this.hospitalWide(),
      this.access.hospitalWideBranches(IPD_PERMISSIONS.roleWrite),
    ]);
    return setup && roles.length > 0 && (await isSuperAdmin(tx, actor));
  }

  private async audit(tx: TenantTx, actor: IpdActor, action: string, id: string): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action,
        entityType: 'ipd_visiting_doctor',
        entityId: id,
        metadata: {},
      },
    });
  }

  private async doctor(tx: TenantTx, actor: IpdActor, id: string) {
    const found = await tx.ipdVisitingDoctor.findFirst({
      where: { id, tenantId: actor.tenantId },
    });
    return found ?? notFound();
  }

  async list(actor: IpdActor) {
    const canEdit = await this.hospitalWide();
    return this.tenantDb.withTenant(async (tx) => {
      const [rows, canLink] = await Promise.all([
        tx.ipdVisitingDoctor.findMany({
          where: { tenantId: actor.tenantId },
          include: {
            logins: {
              where: { active: true },
              include: { user: { select: { displayName: true, email: true } } },
            },
          },
          orderBy: [{ active: 'desc' }, { name: 'asc' }, { id: 'asc' }],
        }),
        this.mayLink(tx, actor),
      ]);
      const signers = await visitingSigners(
        tx,
        actor,
        rows.map((r) => r.id),
      );
      let logins: { userId: string; name: string; email: string }[] = [];
      if (canLink) {
        const sole = [...(await soleVisitingRoleUsers(tx, actor.tenantId))];
        const free = await tx.user.findMany({
          where: {
            tenantId: actor.tenantId,
            id: { in: sole },
            isActive: true,
            ipdVisitingLogins: { none: { active: true } },
            doctorProfiles: { none: {} },
          },
          select: { id: true, displayName: true, email: true },
          orderBy: { displayName: 'asc' },
        });
        logins = free.map((u) => ({ userId: u.id, name: u.displayName, email: u.email }));
      }
      return {
        canEdit,
        canLink,
        /** Logins that may be linked: only the visiting role, not linked, no staff doctor record. */
        logins,
        items: rows.map((r) => {
          const link = r.logins[0];
          return {
            id: r.id,
            name: r.name,
            phone: r.phone,
            registrationNo: r.registrationNo,
            active: r.active,
            login: link
              ? { userId: link.userId, name: link.user.displayName, email: link.user.email }
              : null,
            canSignHere: signers.has(r.id),
          };
        }),
      };
    });
  }

  async setActive(actor: IpdActor, id: string, body: unknown) {
    const { active } = parseActive(body);
    if (!(await this.hospitalWide())) throw new ForbiddenException();
    const now = this.clock.now();
    try {
      return await this.tenantDb.withTenant(async (tx) => {
        const found = await this.doctor(tx, actor, id);
        if (found.active === active) return { id };
        await tx.ipdVisitingDoctor.updateMany({
          where: { id, tenantId: actor.tenantId },
          data: { active, updatedBy: actor.userId, updatedAt: now },
        });
        await this.audit(tx, actor, IPD_AUDIT.visitingDoctorUpdate, id);
        return { id };
      });
    } catch (error) {
      // switched on again while another active record holds the same phone number
      if (isUniqueViolation(error)) return conflict('VISITING_PHONE_TAKEN');
      throw error;
    }
  }

  async link(actor: IpdActor, id: string, body: unknown) {
    const { userId } = parseLink(body);
    const now = this.clock.now();
    try {
      return await this.tenantDb.withTenant(async (tx) => {
        if (!(await this.mayLink(tx, actor))) throw new ForbiddenException();
        const doctor = await this.doctor(tx, actor, id);
        const current = await tx.ipdVisitingLogin.findFirst({
          where: { tenantId: actor.tenantId, visitingDoctorId: id, active: true },
        });
        if (current) return current.userId === userId ? { id } : conflict('ALREADY_LINKED');
        if (!doctor.active) return conflict('VISITING_SWITCHED_OFF');
        const user = await tx.user.findFirst({
          where: { id: userId, tenantId: actor.tenantId, isActive: true },
          select: {
            doctorProfiles: { select: { id: true } },
            ipdVisitingLogins: { where: { active: true }, select: { id: true } },
          },
        });
        if (!user) return notFound();
        if (user.ipdVisitingLogins.length > 0) return conflict('LOGIN_IN_USE');
        if (user.doctorProfiles.length > 0) return conflict('LOGIN_IS_STAFF_DOCTOR');
        if (!(await soleVisitingRoleUsers(tx, actor.tenantId, [userId])).has(userId)) {
          return conflict('LOGIN_NOT_VISITING_ONLY');
        }
        await tx.ipdVisitingLogin.create({
          data: {
            tenantId: actor.tenantId,
            visitingDoctorId: id,
            userId,
            createdBy: actor.userId,
            createdAt: now,
          },
        });
        await this.audit(tx, actor, IPD_AUDIT.visitingLoginCreate, id);
        return { id };
      });
    } catch (error) {
      if (isUniqueViolation(error)) return conflict('ALREADY_LINKED');
      throw error;
    }
  }

  async unlink(actor: IpdActor, id: string, body: unknown) {
    const { reason } = parseUnlink(body);
    const now = this.clock.now();
    return this.tenantDb.withTenant(async (tx) => {
      if (!(await this.mayLink(tx, actor))) throw new ForbiddenException();
      await this.doctor(tx, actor, id);
      const ended = await tx.ipdVisitingLogin.updateMany({
        where: { tenantId: actor.tenantId, visitingDoctorId: id, active: true },
        data: { active: false, endedBy: actor.userId, endedAt: now, reason },
      });
      if (ended.count !== 1) return conflict('NOT_LINKED');
      await this.audit(tx, actor, IPD_AUDIT.visitingLoginEnd, id);
      return { id };
    });
  }
}
