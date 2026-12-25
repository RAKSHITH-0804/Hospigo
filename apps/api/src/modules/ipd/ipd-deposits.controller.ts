import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { BILLING_MODULE_CODE } from '../access/billing-module';
import { RequireModule, RequirePermission } from '../access/permission.decorators';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, idOf, type HttpReq } from './ipd-actor';
import { IpdDepositsService } from './ipd-deposits.service';
import { IPD_MODULE, IPD_PERMISSIONS as P } from './ipd.config';

const COLLECT = [P.depositsCollect, { module: IPD_MODULE }] as const;

/** Deposits of an admission and their receipts. Money is integer paise. */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdDepositsController {
  constructor(private readonly deposits: IpdDepositsService) {}

  @Get('deposit-receipts')
  @RequireModule(BILLING_MODULE_CODE)
  @AuditRead('IPD_DEPOSIT_RECEIPTS_VIEW', 'IPD_ADMISSION')
  @RequirePermission(P.admissionsRead, { module: IPD_MODULE })
  @ApiOperation({
    summary:
      'Deposit receipts of the active branch across patients, newest first (needs ipd.charges.read too)',
  })
  receipts(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.deposits.receipts(actorOf(req), { q, page, pageSize });
  }

  @Get('deposit-options')
  @NotSensitive()
  @RequirePermission(...COLLECT)
  @ApiOperation({ summary: 'Payment modes and the suggested deposit amounts' })
  options(@Req() req: HttpReq) {
    return this.deposits.options(actorOf(req));
  }

  @Post('admissions/:id/deposits')
  @HttpCode(201)
  @RequirePermission(...COLLECT)
  @ApiOperation({
    summary: 'Take a deposit and make its receipt (safe to repeat with the same key)',
  })
  collect(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.deposits.collect(actorOf(req), idOf(id), body);
  }

  @Get('receipts/:id/print')
  @AuditRead('IPD_DEPOSIT_RECEIPT_PRINT', 'IPD_ADMISSION', 'PRINT')
  @RequirePermission(...COLLECT)
  @ApiOperation({ summary: 'What the deposit receipt prints' })
  receipt(@Req() req: HttpReq, @Param('id') id: string) {
    return this.deposits.receipt(actorOf(req), idOf(id));
  }
}
