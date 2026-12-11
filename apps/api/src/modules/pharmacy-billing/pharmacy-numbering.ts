import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { TenantTx } from '../../database/tenant-db';
import { conflict } from '../pharmacy-stock/pharmacy-errors';
import { formatPoNumber } from '../pharmacy-stock/pharmacy-po-number';
import type { NumberKind } from './pharmacy-billing.config';

const FORMAT_COLUMN = {
  BILL: 'billNumberFormat',
  CREDIT_NOTE: 'creditNoteNumberFormat',
  RECEIPT: 'receiptNumberFormat',
} as const;

/**
 * The business profile that applies to a branch (the branch's own, else the hospital default; a switched-off profile
 * does not count) and the gap-free numbers of that profile. A number is taken inside the caller's transaction: if the
 * sale fails, the counter row rolls back with it, so a number is never skipped.
 */
@Injectable()
export class PharmacyNumbering {
  async profileOf(tx: TenantTx, tenantId: string, branchId: string) {
    const own = await tx.pharmacyBusinessProfile.findFirst({
      where: { tenantId, branchId, active: true },
    });
    if (own) return own;
    return tx.pharmacyBusinessProfile.findFirst({
      where: { tenantId, branchId: null, active: true },
    });
  }

  /** The profile or a 409 "no business profile" (a pharmacy cannot bill before its identity is set). */
  async requireProfile(tx: TenantTx, tenantId: string, branchId: string) {
    const profile = await this.profileOf(tx, tenantId, branchId);
    if (!profile) return conflict('PROFILE_MISSING');
    return profile;
  }

  async next(
    tx: TenantTx,
    profile: {
      id: string;
      tenantId: string;
      billNumberFormat: string;
      creditNoteNumberFormat: string;
      receiptNumberFormat: string;
    },
    kind: NumberKind,
    financialYear: number,
  ): Promise<string> {
    const rows = await tx.$queryRaw<
      Array<{ last_number: number }>
    >`INSERT INTO pharmacy_number_counters
         (id, tenant_id, profile_id, kind, financial_year, last_number)
       VALUES (${randomUUID()}, ${profile.tenantId}, ${profile.id}, ${kind}, ${financialYear}, 1)
       ON CONFLICT (tenant_id, profile_id, kind, financial_year)
       DO UPDATE SET last_number = pharmacy_number_counters.last_number + 1
       RETURNING last_number`;
    return formatPoNumber(profile[FORMAT_COLUMN[kind]], financialYear, rows[0]!.last_number);
  }
}
