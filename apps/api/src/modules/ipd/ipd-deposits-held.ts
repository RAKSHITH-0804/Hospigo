/**
 * "Held now": the one rule of the daily collection and of the "Deposits held" tile of the admissions list, so
 * that the two cannot disagree.
 */
import type { TenantTx } from '../../database/tenant-db';
import { Prisma } from '../../generated/prisma';

/**
 * The most that can still be returned now: admission by admission (admitted or waiting to leave), deposits less
 * refunds less what was applied to a bill, never below zero, as the refund rules count it (the database's
 * `ipd_deposit_left`). An admission whose discounts are above its charges takes no refund, so it counts nothing.
 * A refund request still waiting does not lower it: approving it is one of the ways the money goes back.
 */
export async function returnableDeposits(
  tx: TenantTx,
  tenantId: string,
  branchIds: string[],
): Promise<number> {
  /** The standing rows of an account: not a reversal, and not reversed. */
  const standing = (table: Prisma.Sql, type: string) => Prisma.sql`
    (SELECT coalesce(sum(e.amount_paise::bigint), 0) FROM ${table} e
      WHERE e.tenant_id = a.tenant_id AND e.admission_id = a.id AND e.entry_type::text = ${type}
        AND NOT EXISTS (SELECT 1 FROM ${table} r
                         WHERE r.tenant_id = e.tenant_id AND r.reverses_id = e.id))`;
  const money = (table: Prisma.Sql, extra: Prisma.Sql = Prisma.empty) => Prisma.sql`
    (SELECT coalesce(sum(m.amount_paise::bigint), 0) FROM ${table} m
      WHERE m.tenant_id = a.tenant_id AND m.admission_id = a.id ${extra})`;
  const rows = await tx.$queryRaw<Array<{ amt: bigint | number }>>(Prisma.sql`
    SELECT coalesce(sum(greatest(
             ${money(Prisma.sql`payments`)}
             - ${money(Prisma.sql`refunds`)}
             - ${money(Prisma.sql`ledger_entries`, Prisma.sql`AND m.entry_type::text = 'DEPOSIT_APPLIED'`)},
             0)), 0)::bigint AS amt
      FROM ipd_admissions a
     WHERE a.tenant_id = ${tenantId}
       AND a.branch_id IN (${Prisma.join(branchIds)})
       AND a.status::text IN ('ADMITTED', 'DISCHARGE_REQUESTED')
       AND ${standing(Prisma.sql`ipd_discounts`, 'DISCOUNT')}
           <= ${standing(Prisma.sql`ipd_charges`, 'CHARGE')}`);
  return Number(rows[0]?.amt ?? 0);
}
