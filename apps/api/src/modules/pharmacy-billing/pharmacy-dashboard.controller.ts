import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequireAnyPermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { PharmacyRateLimitGuard } from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { PHARMACY_PERMISSION as P } from '../pharmacy-stock/pharmacy-stock.config';
import { MODULE, actorOf, type HttpReq } from './pharmacy-billing.http';
import { PharmacyDashboardService } from './pharmacy-dashboard.service';
import { NotSensitive } from '../activity/activity.decorators';

/**
 * Any right that opens a Pharmacy page may ask (the same list as the sidebar's Dashboard item: every Pharmacy permission
 * except the doctor's stock check). The service builds only the blocks the caller may see.
 */
const DASHBOARD = Object.values(P)
  .filter((code) => code !== P.stockCheck)
  .map((code) => ({ code, module: MODULE.module }));

/** Pharmacy dashboard (one call per page). Read only; tenant and branch come from the token. */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyDashboardController {
  constructor(private readonly dashboard: PharmacyDashboardService) {}

  @Get('dashboard')
  @NotSensitive()
  @RequireAnyPermission(DASHBOARD)
  @ApiOperation({
    summary:
      'The numbers of the Pharmacy dashboard for this branch, in one call (each block only for those who may see it)',
  })
  get(@Req() req: HttpReq) {
    return this.dashboard.dashboard(actorOf(req));
  }
}
