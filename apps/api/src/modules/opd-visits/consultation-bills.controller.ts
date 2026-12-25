import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { BILLING_MODULE_CODE } from '../access/billing-module';
import { RequireModule, RequirePermission } from '../access/permission.decorators';
import { AuditRead } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import type { AccessClaims, HospitalAccessClaims } from '../auth/token.types';
import { isHospitalTokenType } from '../auth/token.types';
import { ConsultationBillsService } from './consultation-bills.service';
import { OPD_VISITS_CONFIG as C } from './opd-visits.config';

type HttpReq = { auth?: AccessClaims };

function positiveInt(raw: unknown, fallback: number, max: number): number {
  const n = Number(raw);
  return typeof raw !== 'string' || !Number.isInteger(n) || n < 1 ? fallback : Math.min(n, max);
}

@ApiTags('opd-visits')
@Controller()
@TokenKinds('HOSPITAL')
@RequireModule(BILLING_MODULE_CODE)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class ConsultationBillsController {
  constructor(private readonly bills: ConsultationBillsService) {}

  @Get('opd/consultation-bills')
  @AuditRead('CONSULTATION_BILLS_VIEW', 'OPD_BILL')
  @RequirePermission('opd.billing.read', { module: 'OPD' })
  @ApiOperation({
    summary:
      'Consultation bills of the active branch, newest first (search by bill number, receipt number, UHID or name)',
  })
  list(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    if (!req.auth || !isHospitalTokenType(req.auth.tokenType)) {
      throw new UnauthorizedException('Hospital token required');
    }
    const claims = req.auth as HospitalAccessClaims;
    return this.bills.list(
      { tenantId: claims.tenantId, userId: claims.userId, branchId: claims.branchId },
      {
        q: typeof q === 'string' ? q : undefined,
        page: positiveInt(page, 1, C.listMaxPage),
        pageSize: positiveInt(pageSize, C.listDefaultPageSize, C.listMaxPageSize),
      },
    );
  }
}
