/**
 * The person's token number is read AFTER the roles: a promotion that commits while they are being read
 * can never pair an old token with new roles.
 */
import { UnauthorizedException } from '@nestjs/common';
import { runWithContext } from '../../common/request-context';
import type { TenantDb } from '../../database/tenant-db';
import { AccessService } from './access.service';

/** A database where the number can move to 1 while the roles are being read. */
function database(promotionDuringRoleRead: boolean): TenantDb {
  let number = 0;
  const tx = {
    hospital: { findUnique: async () => ({ isActive: true, status: 'ACTIVE' }) },
    user: { findFirst: async () => ({ isActive: true, tokenVersion: number }) },
    branch: { findMany: async () => [] },
    userBranch: { findMany: async () => [] },
    roleAssignment: {
      findMany: async () => {
        if (promotionDuringRoleRead) number = 1;
        return [];
      },
    },
    branchModule: { findMany: async () => [] },
  };
  return { withTenant: async (fn: (t: unknown) => unknown) => fn(tx) } as unknown as TenantDb;
}

const asRequest = <T>(tokenVersion: number | undefined, fn: () => Promise<T>): Promise<T> =>
  runWithContext(
    {
      tenantId: 't',
      userId: 'u',
      kind: 'HOSPITAL',
      activeBranchId: 'b',
      requestId: 'r',
      tokenVersion,
    },
    fn,
  );

describe('AccessService: the token number', () => {
  it('refuses when a promotion commits while the roles are being read', async () => {
    const access = new AccessService(database(true));
    await expect(asRequest(0, () => access.requireCurrentToken())).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(asRequest(0, () => access.can('user.write', 'b'))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('accepts a token with the current number', async () => {
    const access = new AccessService(database(false));
    await expect(asRequest(0, () => access.requireCurrentToken())).resolves.toBeUndefined();
  });

  it('asks for no number where there is no token (jobs, internal work)', async () => {
    const access = new AccessService(database(true));
    await expect(asRequest(undefined, () => access.can('user.write', 'b'))).resolves.toBe(false);
  });
});
