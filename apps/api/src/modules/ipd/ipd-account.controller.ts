import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { AuditRead } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { IpdAccountService } from './ipd-account.service';
import { actorOf, idOf, type HttpReq } from './ipd-actor';
import { IPD_MODULE, IPD_PERMISSIONS as P } from './ipd.config';

const WRITE = [P.chargesWrite, { module: IPD_MODULE }] as const;
const APPROVE = [P.discountsApprove, { module: IPD_MODULE }] as const;

/** Charges and discounts of an admission. Money is integer paise. */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdAccountController {
  constructor(private readonly accounts: IpdAccountService) {}

  @Get('admissions/:id/account')
  @AuditRead('IPD_ACCOUNT_VIEW', 'IPD_ADMISSION')
  @RequirePermission(P.chargesRead, { module: IPD_MODULE })
  @ApiOperation({ summary: 'Charges, discounts, days not yet added and the balance' })
  view(@Req() req: HttpReq, @Param('id') id: string) {
    return this.accounts.view(actorOf(req), idOf(id));
  }

  @Post('admissions/:id/account/refresh')
  @HttpCode(200)
  @RequirePermission(...WRITE)
  @ApiOperation({ summary: 'Add the daily charges of the finished days (safe to repeat)' })
  refresh(@Req() req: HttpReq, @Param('id') id: string) {
    return this.accounts.refresh(actorOf(req), idOf(id));
  }

  @Post('admissions/:id/charges')
  @HttpCode(201)
  @RequirePermission(...WRITE)
  @ApiOperation({ summary: 'Add another charge (description, quantity, price, date)' })
  addCharge(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.accounts.addCharge(actorOf(req), idOf(id), body);
  }

  @Post('charges/:id/reverse')
  @HttpCode(200)
  @RequirePermission(...APPROVE)
  @ApiOperation({ summary: 'Take a hand-entered charge back, with a reason' })
  reverseCharge(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.accounts.reverseCharge(actorOf(req), idOf(id), body);
  }

  @Post('admissions/:id/discounts')
  @HttpCode(201)
  @RequirePermission(...APPROVE)
  @ApiOperation({ summary: 'Give a flat discount, never above the charges' })
  addDiscount(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.accounts.addDiscount(actorOf(req), idOf(id), body);
  }

  @Post('discounts/:id/reverse')
  @HttpCode(200)
  @RequirePermission(...APPROVE)
  @ApiOperation({ summary: 'Take a discount back, with a reason' })
  reverseDiscount(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.accounts.reverseDiscount(actorOf(req), idOf(id), body);
  }
}
