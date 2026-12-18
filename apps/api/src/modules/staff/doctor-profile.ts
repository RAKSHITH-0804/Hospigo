import type { TenantTx } from '../../database/tenant-db';
import { DOCTOR_CODE_PREFIX, DOCTOR_CODE_WIDTH } from './staff.config';

/** A person who works as a doctor needs a doctor profile (code DR001, DR002 ...); an existing one is switched back on. */
export async function ensureDoctorProfile(
  tx: TenantTx,
  tenantId: string,
  userId: string,
): Promise<void> {
  const existing = await tx.doctorProfile.findFirst({ where: { tenantId, userId } });
  if (existing) {
    if (!existing.active) {
      await tx.doctorProfile.update({ where: { id: existing.id }, data: { active: true } });
    }
    return;
  }
  const rows = await tx.doctorProfile.findMany({
    where: { tenantId, code: { startsWith: DOCTOR_CODE_PREFIX } },
    select: { code: true },
  });
  let max = 0;
  for (const row of rows) {
    const match = new RegExp(`^${DOCTOR_CODE_PREFIX}(\\d+)$`, 'i').exec(row.code);
    if (match) max = Math.max(max, Number(match[1]));
  }
  await tx.doctorProfile.create({
    data: {
      tenantId,
      userId,
      code: `${DOCTOR_CODE_PREFIX}${String(max + 1).padStart(DOCTOR_CODE_WIDTH, '0')}`,
    },
  });
}
