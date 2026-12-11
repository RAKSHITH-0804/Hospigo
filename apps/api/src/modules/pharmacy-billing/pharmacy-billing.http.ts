import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { AccessClaims, HospitalAccessClaims } from '../auth/token.types';
import { isHospitalTokenType } from '../auth/token.types';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { PHARMACY_MODULE_CODE } from '../pharmacy-stock/pharmacy-stock.config';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';

export type HttpReq = { auth?: AccessClaims };
export const MODULE = { module: PHARMACY_MODULE_CODE } as const;

/** Hospital, branch and user come ONLY from the verified token, never from the request. */
export function actorOf(req: HttpReq): PharmacyActor {
  if (!req.auth || !isHospitalTokenType(req.auth.tokenType)) {
    throw new UnauthorizedException('Hospital token required');
  }
  const claims = req.auth as HospitalAccessClaims;
  return { tenantId: claims.tenantId, userId: claims.userId, branchId: claims.branchId };
}

export function idOf(value: string): string {
  if (!C.idPattern.test(value)) throw new BadRequestException('id is not valid');
  return value;
}

export const textOf = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
export const numberOf = (raw: string | undefined): number | undefined => {
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 1 ? n : undefined;
};
export const keyOf = (h: string | string[] | undefined): string | null =>
  typeof h === 'string' && h.trim() !== '' ? h.trim() : null;
