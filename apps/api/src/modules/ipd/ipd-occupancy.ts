import { Injectable } from '@nestjs/common';
import type { TenantTx } from '../../database/tenant-db';

export type BedScope = { categoryId: string } | { wardId: string } | { bedId: string };

/**
 * What patients have to do with beds, wards and categories. Phase 2 has no admissions yet, so the answers
 * are empty; the admissions step fills them in. Setup asks here before it removes, deactivates or changes.
 */
@Injectable()
export class IpdOccupancy {
  /** True when any patient was ever in a bed of this scope: it can then only be made inactive. */
  async hasHadPatient(_tx: TenantTx, _tenantId: string, _scope: BedScope): Promise<boolean> {
    return false;
  }

  /** The genders (patient codes) of the people in a bed of this scope right now. */
  async currentGenders(
    _tx: TenantTx,
    _tenantId: string,
    _scope: BedScope,
  ): Promise<Array<string | null>> {
    return [];
  }
}
