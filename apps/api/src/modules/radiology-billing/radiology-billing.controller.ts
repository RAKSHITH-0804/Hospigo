import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { BillInvestigationsDto } from '../opd-investigations/dto/investigations.dto';
import { actorOf, positiveInt, type HttpReq } from '../radiology-core/radiology-actor';
import {
  RADIOLOGY_CONFIG as C,
  RADIOLOGY_MODULE_CODE as MODULE,
  RADIOLOGY_PERMISSION as P,
} from '../radiology-core/radiology.config';
import { RadiologyBillingService } from './radiology-billing.service';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';

/** The people who may look at investigation bills: OPD billing readers (all bills) or Radiology bill readers (scan bills). */
const READ_BILLS = [
  { code: 'opd.billing.read', module: 'OPD' },
  { code: P.billsRead, module: MODULE },
] as const;

function idOf(value: string): string {
  if (!C.idPattern.test(value)) {
    throw new BadRequestException('id is not valid');
  }
  return value;
}

/**
 * Radiology R3: bill and payment of scans at reception, the list of scan bills and the receipt print data.
 * No price, discount or branch can be sent: the price is the catalogue price in force, the branch is the token's.
 */
@ApiTags('radiology')
@ApiBearerAuth()
@Controller('radiology')
@TokenKinds('HOSPITAL')
export class RadiologyBillingController {
  constructor(private readonly billing: RadiologyBillingService) {}

  @Get('payment-modes')
  @NotSensitive()
  @RequirePermission(P.billsCollect, { module: MODULE })
  @ApiOperation({ summary: 'Active payment modes for the take-payment box (the default first)' })
  paymentModes(@Req() req: HttpReq) {
    return this.billing.paymentModes(actorOf(req));
  }

  @Post('orders/:visitId/bills')
  @HttpCode(201)
  @RequirePermission(P.billsCollect, { module: MODULE })
  @ApiOperation({
    summary:
      'Bill the scans the patient will take (one bill, one receipt, one or several payment modes). Same key again returns the same bill.',
  })
  bill(
    @Req() req: HttpReq,
    @Param('visitId') visitId: string,
    @Body() body: BillInvestigationsDto,
  ) {
    return this.billing.bill(actorOf(req), idOf(visitId), body);
  }

  @Get('bills')
  @NotSensitive()
  @RequirePermission(P.billsRead, { module: MODULE })
  @ApiOperation({
    summary: 'Scan bills of the active branch (search by bill number, name or UHID)',
  })
  list(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.billing.list(actorOf(req), {
      q: typeof q === 'string' ? q : undefined,
      page: positiveInt(page, 1, Number.MAX_SAFE_INTEGER),
      pageSize: positiveInt(pageSize, C.listDefaultPageSize, C.listMaxPageSize),
    });
  }

  @Get('bills/:id')
  @AuditRead('RADIOLOGY_BILL_VIEW', 'RADIOLOGY_BILL')
  @RequirePermission(P.billsRead, { module: MODULE })
  @ApiOperation({ summary: 'One scan bill with its lines and payments' })
  one(@Req() req: HttpReq, @Param('id') id: string) {
    return this.billing.one(actorOf(req), idOf(id));
  }

  @Get('bills/:id/print-data')
  @AuditRead('RADIOLOGY_BILL_PRINT', 'RADIOLOGY_BILL', 'PRINT')
  @RequirePermission(P.billsRead, { module: MODULE })
  @ApiOperation({ summary: 'Everything the receipt needs (audited; a later print is a duplicate)' })
  printData(@Req() req: HttpReq, @Param('id') id: string) {
    return this.billing.printData(actorOf(req), idOf(id));
  }

  // ------------------------------------------------------------------ Investigations page (lab tests and scans together)

  @Get('investigations/pending')
  @NotSensitive()
  @RequirePermission('opd.investigations.bill', { module: 'OPD' })
  @ApiOperation({
    summary:
      'Tests to bill: lab tests and scans ordered by the doctors and not yet billed (scans only with the Radiology orders code)',
  })
  hubPending(@Req() req: HttpReq) {
    return this.billing.hubPending(actorOf(req));
  }

  @Post('investigations/:visitId/bills')
  @HttpCode(201)
  @RequirePermission('opd.investigations.bill', { module: 'OPD' })
  @ApiOperation({
    summary:
      'Bill the lab tests and the scans the patient takes: ONE bill, ONE receipt (needs opd.billing.collect, and radiology.bills.collect when a scan is on the bill or marked not taken)',
  })
  hubBill(
    @Req() req: HttpReq,
    @Param('visitId') visitId: string,
    @Body() body: BillInvestigationsDto,
  ) {
    return this.billing.hubBill(actorOf(req), idOf(visitId), body);
  }

  @Get('investigations/receipts')
  @NotSensitive()
  @RequireAnyPermission(READ_BILLS)
  @ApiOperation({
    summary: 'Receipts: investigation bills (search by bill number, receipt number, UHID or name)',
  })
  hubReceipts(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.billing.hubReceipts(actorOf(req), {
      q: typeof q === 'string' ? q : undefined,
      page: positiveInt(page, 1, Number.MAX_SAFE_INTEGER),
      pageSize: positiveInt(pageSize, C.listDefaultPageSize, C.listMaxPageSize),
    });
  }

  @Get('investigations/bills/:id/print-data')
  @AuditRead('INVESTIGATION_BILL_PRINT', 'RADIOLOGY_BILL', 'PRINT')
  @RequireAnyPermission(READ_BILLS)
  @ApiOperation({
    summary: 'Everything the printed bill needs (audited; a later print is a duplicate)',
  })
  hubPrintData(@Req() req: HttpReq, @Param('id') id: string) {
    return this.billing.hubPrintData(actorOf(req), idOf(id));
  }
}
