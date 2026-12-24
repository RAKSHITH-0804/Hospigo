import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { AuditRead } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, idOf, type HttpReq } from './ipd-actor';
import { IpdRefundsService } from './ipd-refunds.service';
import { IPD_MODULE, IPD_PERMISSIONS as P } from './ipd.config';

const REQUEST = [P.refundsRequest, { module: IPD_MODULE }] as const;
const APPROVE = [P.refundsApprove, { module: IPD_MODULE }] as const;

/** Refunds of deposits: asked for by one person and decided by another, or by an Admin alone. */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdRefundsController {
  constructor(private readonly refunds: IpdRefundsService) {}

  @Post('admissions/:id/refund-requests')
  @HttpCode(201)
  @RequirePermission(...REQUEST)
  @ApiOperation({ summary: 'Ask for part of a deposit back, with a reason' })
  request(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.refunds.request(actorOf(req), idOf(id), body);
  }

  @Get('admissions/:id/refund-now')
  @AuditRead('IPD_REFUND_SPLIT_VIEW', 'IPD_ADMISSION')
  @RequirePermission(...APPROVE)
  @ApiOperation({ summary: 'How an amount would go back, for a refund by one Admin' })
  split(@Req() req: HttpReq, @Param('id') id: string, @Query('amountPaise') amount?: string) {
    return this.refunds.split(actorOf(req), idOf(id), amount);
  }

  @Post('admissions/:id/refund-now')
  @HttpCode(201)
  @RequirePermission(...APPROVE)
  @ApiOperation({ summary: 'A Super Admin or Admin refunds a deposit alone, in one step' })
  refundNow(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.refunds.refundNow(actorOf(req), idOf(id), body);
  }

  @Get('refund-requests')
  @AuditRead('IPD_REFUND_REQUESTS_VIEW', 'IPD_ADMISSION')
  @RequirePermission(...APPROVE)
  @ApiOperation({ summary: 'Deposit refunds that wait, and those decided in the last 7 days' })
  list(@Req() req: HttpReq) {
    return this.refunds.list(actorOf(req));
  }

  @Post('refund-requests/:id/approve')
  @HttpCode(200)
  @RequirePermission(...APPROVE)
  @ApiOperation({ summary: 'Approve and return the money in the mode it came in' })
  approve(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.refunds.approve(actorOf(req), idOf(id), body);
  }

  @Post('refund-requests/:id/reject')
  @HttpCode(200)
  @RequirePermission(...APPROVE)
  @ApiOperation({ summary: 'Decline, with a note' })
  reject(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.refunds.reject(actorOf(req), idOf(id), body);
  }
}
