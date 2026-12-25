import { Controller, Get, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { NotSensitive } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, type HttpReq } from './ipd-actor';
import { IpdWaitingService, WAITING_PERMISSION } from './ipd-waiting.service';
import { IPD_MODULE, IPD_PERMISSIONS } from './ipd.config';

/** The numbers the bell asks for: one address for each kind of thing that waits, counts only. */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd/waiting')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdWaitingController {
  constructor(private readonly waiting: IpdWaitingService) {}

  @Get('refunds')
  @NotSensitive()
  @RequirePermission(WAITING_PERMISSION.refunds, { module: IPD_MODULE })
  @ApiOperation({ summary: 'Deposit refunds waiting that someone else asked for' })
  async refunds(@Req() req: HttpReq) {
    const found = await this.waiting.counts(actorOf(req), ['refunds']);
    return { count: found.refundsToApprove ?? 0 };
  }

  @Get('cancellations')
  @NotSensitive()
  @RequireAnyPermission([
    { code: WAITING_PERMISSION.cancellations, module: IPD_MODULE },
    { code: IPD_PERMISSIONS.discountsApprove, module: IPD_MODULE },
  ])
  @ApiOperation({ summary: 'Cancellations of admissions and orders waiting that others asked for' })
  async cancellations(@Req() req: HttpReq) {
    const found = await this.waiting.counts(actorOf(req), ['cancellations']);
    return { count: found.cancellationsToApprove ?? 0 };
  }

  @Get('discounts')
  @NotSensitive()
  @RequirePermission(WAITING_PERMISSION.discounts, { module: IPD_MODULE })
  @ApiOperation({ summary: 'Admissions whose discounts are more than their charges' })
  async discounts(@Req() req: HttpReq) {
    const found = await this.waiting.counts(actorOf(req), ['discounts']);
    return { count: found.discountsAboveCharges ?? 0 };
  }

  @Get('visit-fees')
  @NotSensitive()
  @RequirePermission(WAITING_PERMISSION.visitFees, { module: IPD_MODULE })
  @ApiOperation({ summary: 'Waiting visits whose doctor has no visit fee set' })
  async visitFees(@Req() req: HttpReq) {
    const found = await this.waiting.counts(actorOf(req), ['visitFees']);
    return { count: found.visitsWithoutFee ?? 0 };
  }
}
