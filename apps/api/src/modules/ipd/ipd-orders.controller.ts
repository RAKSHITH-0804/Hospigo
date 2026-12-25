import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { AuditRead } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { RADIOLOGY_MODULE_CODE, RADIOLOGY_PERMISSION } from '../radiology-core/radiology.config';
import { actorOf, idOf, type HttpReq } from './ipd-actor';
import { IpdOrdersService } from './ipd-orders.service';
import { IPD_MODULE, IPD_PERMISSIONS as P } from './ipd.config';

const READ = [P.admissionsRead, { module: IPD_MODULE }] as const;
const RAISE = [P.ordersRaise, { module: IPD_MODULE }] as const;

/** Tests and scans raised from the patient's file and charged to the admission. */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdOrdersController {
  constructor(private readonly orders: IpdOrdersService) {}

  @Get('admissions/:id/orders')
  @AuditRead('IPD_ORDERS_VIEW', 'IPD_ADMISSION')
  @RequirePermission(...READ)
  @ApiOperation({ summary: 'The inpatient orders of an admission, newest first' })
  list(@Req() req: HttpReq, @Param('id') id: string) {
    return this.orders.list(actorOf(req), idOf(id));
  }

  @Get('admissions/:id/order-items')
  @AuditRead('IPD_ORDER_ITEMS_VIEW', 'IPD_ADMISSION')
  @RequirePermission(...RAISE)
  @ApiOperation({ summary: 'Tests and scans that may be ordered, with what is already there' })
  items(@Req() req: HttpReq, @Param('id') id: string) {
    return this.orders.items(actorOf(req), idOf(id));
  }

  @Post('admissions/:id/orders')
  @HttpCode(201)
  @RequirePermission(...RAISE)
  @ApiOperation({
    summary: "Order tests and scans, each charged to the admission at today's price",
  })
  raise(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.orders.raise(actorOf(req), idOf(id), body);
  }

  @Post('admissions/:id/orders/move')
  @HttpCode(201)
  @RequirePermission(...RAISE)
  @ApiOperation({ summary: 'Move a waiting outpatient test to the admission' })
  move(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.orders.move(actorOf(req), idOf(id), body);
  }

  @Post('orders/:id/done')
  @HttpCode(200)
  @RequirePermission(...RAISE)
  @ApiOperation({ summary: 'Mark a lab test done' })
  done(@Req() req: HttpReq, @Param('id') id: string) {
    return this.orders.markDone(actorOf(req), idOf(id));
  }

  @Post('orders/:id/cancellation')
  @HttpCode(200)
  // reception (who holds the charges right) and Admin; who only orders asks instead
  @RequireAnyPermission([
    { code: P.chargesWrite, module: IPD_MODULE },
    { code: P.discountsApprove, module: IPD_MODULE },
  ])
  @ApiOperation({ summary: 'Cancel an order with a reason and take its charge off' })
  cancel(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.orders.cancel(actorOf(req), idOf(id), body);
  }

  @Post('scans/:id/not-done')
  @HttpCode(200)
  @RequirePermission(RADIOLOGY_PERMISSION.scanPerform, { module: RADIOLOGY_MODULE_CODE })
  @ApiOperation({ summary: 'Mark an inpatient scan not done and take its charge off' })
  notDone(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.orders.notDone(actorOf(req), idOf(id), body);
  }

  @Get('admissions/:id/orders/:orderId/report')
  // the radiology service writes the report's own line; the admission's line is written as well
  @AuditRead('IPD_ORDER_REPORT_DOWNLOAD', 'IPD_ADMISSION', 'DOWNLOAD', { ownLine: true })
  @RequirePermission(...READ)
  @ApiOperation({ summary: 'The scan report of one order of this admission (also needs sheets)' })
  async report(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Param('orderId') orderId: string,
    @Res({ passthrough: true }) res: { set: (headers: Record<string, string>) => void },
  ) {
    const found = await this.orders.report(actorOf(req), idOf(id), idOf(orderId, 'orderId'));
    res.set({
      'Content-Type': found.contentType,
      ...(found.sizeBytes === null ? {} : { 'Content-Length': String(found.sizeBytes) }),
      'Content-Disposition': `${found.inline ? 'inline' : 'attachment'}; filename="${found.filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    return new StreamableFile(found.stream);
  }
}
