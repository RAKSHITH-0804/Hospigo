import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma';
import { requireContext } from '../common/request-context';
import { databaseRefusal } from './db-refusal';
import { PrismaService } from './prisma.service';

export type TenantTx = Prisma.TransactionClient;

/**
 * The only tenant-scoped database door for feature code.
 * Sets app.tenant_id LOCAL to the transaction from request context, and app.actor_user_id (the id of
 * the signed-in person, empty when nobody is) for the account rules of the database.
 * Nothing outside this class may set these session variables.
 */
@Injectable()
export class TenantDb {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Runs `fn` in one transaction of the request's hospital. `options.timeoutMs` lifts the usual
   * short limit for the few jobs that really take long (an Excel upload saves thousands of rows).
   */
  async withTenant<T>(
    fn: (tx: TenantTx) => Promise<T>,
    options?: { timeoutMs?: number; amendAddsTests?: boolean },
  ): Promise<T> {
    const ctx = requireContext();
    if (ctx.kind === 'HQ' || ctx.kind === 'PATIENT') {
      throw new Error(`TenantDb refused: ${ctx.kind} context cannot open a tenant transaction`);
    }
    if (!ctx.tenantId) {
      throw new Error('TenantDb refused: no tenant in request context');
    }
    const tenantId = ctx.tenantId;
    const requestId = ctx.requestId ?? '';
    const activityModule = ctx.activityModule ?? '';
    const hq = ctx.hqActor;
    const actorUserId = ctx.userId ?? '';
    const run = this.prisma.$transaction(
      async (tx) => {
        // one round trip: the hospital and who is acting, plus the request id and module that the audit trigger
        // stamps on every line
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true),
          set_config('app.actor_user_id', ${actorUserId}, true),
          set_config('app.request_id', ${requestId}, true),
          set_config('app.activity_module', ${activityModule}, true),
          set_config('app.hq_actor_id', ${hq?.id ?? ''}, true),
          set_config('app.hq_actor_name', ${hq?.name ?? ''}, true),
          set_config('app.hq_actor_role', ${hq?.role ?? ''}, true)`;
        if (options?.amendAddsTests) {
          // Only an amend of a completed note that adds tests passes this (the order trigger checks for it).
          await tx.$executeRaw`SELECT set_config('app.amend_tests', 'on', true)`;
        }
        return fn(tx);
      },
      options?.timeoutMs ? { timeout: options.timeoutMs, maxWait: 10_000 } : undefined,
    );
    try {
      return await run;
    } catch (error) {
      // a write the database's own rules refused (also at COMMIT) is answered like the API's refusal
      throw databaseRefusal(error) ?? error;
    }
  }
}
