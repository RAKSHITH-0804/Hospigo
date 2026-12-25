/**
 * Who may refund a deposit alone, and how much (docs/ipd/approvals-plan.md, steps 3 and 4).
 *
 * Only a ready-made Super Admin or Admin role that itself holds ipd.refunds.approve and covers the branch: a
 * custom role that was given the same permission is not enough. The database holds the same rule and the same
 * limit when the row is written (20261231140000 and 20261231140100); a test compares the two.
 */
import type { TenantTx } from '../../database/tenant-db';
import { isSuperAdmin } from '../staff/account-guard';
import { BRANCH_ADMIN_ROLE_CODE, SUPER_ADMIN_ROLE_CODE } from '../staff/staff.config';
import type { IpdActor } from './ipd-actor';
import { IPD_PERMISSIONS } from './ipd.config';

export type AloneRule = {
  /** The branch's amount for one admission; null when no amount limits this person. */
  limitPaise: number | null;
  /** What the one-person refunds of the admission have not used yet; null when no amount limits. */
  leftPaise: number | null;
};

/**
 * Null: this person may not refund alone in this branch. The caller has already checked the permission and the
 * module (the route guard); this adds which role the permission must come from.
 */
export async function aloneRule(
  tx: TenantTx,
  actor: IpdActor,
  admissionId: string,
): Promise<AloneRule | null> {
  const holds = await tx.roleAssignment.findFirst({
    where: {
      tenantId: actor.tenantId,
      userId: actor.userId,
      isActive: true,
      user: { isActive: true },
      role: {
        isActive: true,
        isSystem: true,
        code: { in: [SUPER_ADMIN_ROLE_CODE, BRANCH_ADMIN_ROLE_CODE] },
        permissions: {
          some: {
            isActive: true,
            permission: { code: IPD_PERMISSIONS.refundsApprove, isActive: true },
          },
        },
      },
      OR: [
        { scopeType: 'HOSPITAL' },
        {
          branches: { some: { branchId: actor.branchId, isActive: true } },
          user: { userBranches: { some: { branchId: actor.branchId, isActive: true } } },
        },
      ],
    },
    select: { id: true },
  });
  if (!holds) return null;
  // the Super Admin is not limited
  if (await isSuperAdmin(tx, actor)) return { limitPaise: null, leftPaise: null };
  const settings = await tx.ipdSettings.findUnique({
    where: { tenantId_branchId: { tenantId: actor.tenantId, branchId: actor.branchId } },
    select: { adminRefundAloneLimitPaise: true },
  });
  const limitPaise = settings?.adminRefundAloneLimitPaise ?? null;
  if (limitPaise === null) return { limitPaise: null, leftPaise: null };
  // every one-person refund of the admission counts, so an amount cannot be split
  const used = await tx.refundRequest.aggregate({
    where: { tenantId: actor.tenantId, admissionId, direct: true },
    _sum: { amountPaise: true },
  });
  return { limitPaise, leftPaise: Math.max(limitPaise - (used._sum.amountPaise ?? 0), 0) };
}
