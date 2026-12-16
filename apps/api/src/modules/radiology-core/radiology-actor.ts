import { UnauthorizedException } from '@nestjs/common';
import type { AccessClaims, HospitalAccessClaims } from '../auth/token.types';
import { isHospitalTokenType } from '../auth/token.types';

export type RadiologyActor = { tenantId: string; userId: string; branchId: string };
export type HttpReq = { auth?: AccessClaims };

/** Hospital, branch and user come ONLY from the verified token, never from the request. */
export function actorOf(req: HttpReq): RadiologyActor {
  if (!req.auth || !isHospitalTokenType(req.auth.tokenType)) {
    throw new UnauthorizedException('Hospital token required');
  }
  const claims = req.auth as HospitalAccessClaims;
  return { tenantId: claims.tenantId, userId: claims.userId, branchId: claims.branchId };
}

export function positiveInt(raw: string | undefined, fallback: number, max: number): number {
  const n = Number(raw);
  return !raw || !Number.isInteger(n) || n < 1 ? fallback : Math.min(n, max);
}
