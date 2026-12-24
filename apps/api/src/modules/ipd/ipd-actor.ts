import { UnauthorizedException } from '@nestjs/common';
import type { AccessClaims, HospitalAccessClaims } from '../auth/token.types';
import { isHospitalTokenType } from '../auth/token.types';
import { invalid } from './ipd-errors';
import { IPD_LIMITS } from './ipd.config';

export type IpdActor = { tenantId: string; userId: string; branchId: string };
export type HttpReq = { auth?: AccessClaims };

/** Hospital, branch and user come ONLY from the verified token, never from the request. */
export function actorOf(req: HttpReq): IpdActor {
  if (!req.auth || !isHospitalTokenType(req.auth.tokenType)) {
    throw new UnauthorizedException('Hospital token required');
  }
  const claims = req.auth as HospitalAccessClaims;
  return { tenantId: claims.tenantId, userId: claims.userId, branchId: claims.branchId };
}

export function idOf(value: string, field = 'id'): string {
  return IPD_LIMITS.idPattern.test(value) ? value : invalid(field, 'ID_INVALID');
}
