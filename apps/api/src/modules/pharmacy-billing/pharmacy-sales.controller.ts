import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { PharmacyRateLimitGuard } from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { PHARMACY_PERMISSION as P } from '../pharmacy-stock/pharmacy-stock.config';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';
import {
  MODULE,
  actorOf,
  idOf,
  keyOf,
  numberOf,
  textOf,
  type HttpReq,
} from './pharmacy-billing.http';
import { PharmacyBillPrintService } from './pharmacy-bill-print.service';
import { PharmacySalesService } from './pharmacy-sales.service';

const COUNTER = [
  { code: P.salesWrite, module: MODULE.module },
  { code: P.dispenseWrite, module: MODULE.module },
];

/** The payment modes are also needed to take a dues payment, give a refund and count a shift. */
const MODES = [
  ...COUNTER,
  { code: P.creditSettle, module: MODULE.module },
  { code: P.returnsCreate, module: MODULE.module },
  { code: P.shiftUse, module: MODULE.module },
];

/**
 * Pharmacy Part 10: the counter sale. Selling needs pharmacy.sales.write (a walk-in) or pharmacy.dispense.write (a
 * prescription). The bill list needs pharmacy.sales.read; a pharmacist opens only the bills they made. The customer's
 * purchase history needs pharmacy.customers.read. Hospital staff outside the pharmacy hold none of these.
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacySalesController {
  constructor(
    private readonly sales: PharmacySalesService,
    private readonly prints: PharmacyBillPrintService,
  ) {}

  @Get('counter/medicines')
  @RequireAnyPermission(COUNTER)
  @ApiOperation({
    summary: 'Search medicines for the counter (what can be sold now, loose or by pack)',
  })
  search(@Req() req: HttpReq, @Query('q') q?: string, @Query('ids') ids?: string) {
    const list = (textOf(ids) ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter((x) => x !== '');
    if (list.length > 0)
      return this.sales.medicinesByIds(actorOf(req), list.slice(0, 40).map(idOf));
    return this.sales.searchMedicines(actorOf(req), textOf(q) ?? '');
  }

  @Get('counter/medicines/:id/batches')
  @RequireAnyPermission(COUNTER)
  @ApiOperation({
    summary:
      'The batches of one medicine that can be sold now (outside the stop window, earliest expiry first)',
  })
  batches(@Req() req: HttpReq, @Param('id') id: string) {
    return this.sales.counterBatches(actorOf(req), idOf(id));
  }

  @Get('counter/payment-modes')
  @RequireAnyPermission(MODES)
  @ApiOperation({ summary: 'The payment modes the counter may take' })
  modes(@Req() req: HttpReq) {
    return this.sales.paymentModes(actorOf(req));
  }

  @Post('sales/quote')
  @HttpCode(200)
  @RequireAnyPermission(COUNTER)
  @ApiOperation({
    summary: 'Price a basket and pick batches (earliest expiry first). Writes nothing.',
  })
  quote(@Req() req: HttpReq, @Body() body: unknown) {
    return this.sales.quote(actorOf(req), body);
  }

  @Post('sales')
  @HttpCode(201)
  @RequireAnyPermission(COUNTER)
  @ApiOperation({
    summary:
      'Make a sale: bill, stock, payments and register entries in one step (Idempotency-Key)',
  })
  create(@Req() req: HttpReq, @Body() body: unknown, @Headers(C.keyHeader) key?: string) {
    return this.sales.create(actorOf(req), body, keyOf(key));
  }

  @Get('sales')
  @RequirePermission(P.salesRead, MODULE)
  @ApiOperation({ summary: 'The pharmacy bills of this branch (dates, number, status, customer)' })
  list(
    @Req() req: HttpReq,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('customerId') customerId?: string,
    @Query('kind') kind?: string,
    @Query('page') page?: string,
  ) {
    return this.sales.list(actorOf(req), {
      kind: textOf(kind),
      from: textOf(from),
      to: textOf(to),
      q: textOf(q),
      status: textOf(status),
      customerId: textOf(customerId),
      page: numberOf(page) ?? 1,
    });
  }

  @Get('sales/mine')
  @RequireAnyPermission(COUNTER)
  @ApiOperation({ summary: 'The bills you made yourself at this branch (dates, number, status)' })
  mine(
    @Req() req: HttpReq,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
  ) {
    const actor = actorOf(req);
    return this.sales.list(actor, {
      from: textOf(from),
      to: textOf(to),
      q: textOf(q),
      status: textOf(status),
      page: numberOf(page) ?? 1,
      billedBy: actor.userId,
    });
  }

  @Get('sales/department-summary')
  @RequirePermission(P.salesRead, MODULE)
  @ApiOperation({
    summary: 'What was given to hospital departments and paid for by patients, per department',
  })
  departmentSummary(@Req() req: HttpReq, @Query('from') from?: string, @Query('to') to?: string) {
    return this.sales.departmentSummary(actorOf(req), { from: textOf(from), to: textOf(to) });
  }

  @Get('sales/:id')
  @RequireAnyPermission([...COUNTER, { code: P.salesRead, module: MODULE.module }])
  @ApiOperation({ summary: 'One bill (a pharmacist sees only their own)' })
  one(@Req() req: HttpReq, @Param('id') id: string) {
    return this.sales.get(actorOf(req), idOf(id));
  }

  @Get('sales/:id/print-data')
  @RequireAnyPermission([...COUNTER, { code: P.salesRead, module: MODULE.module }])
  @ApiOperation({
    summary: 'Everything a bill print needs (A4, A5 or plain text); a second print says DUPLICATE',
  })
  printData(@Req() req: HttpReq, @Param('id') id: string, @Query('layout') layout?: string) {
    return this.prints.printData(actorOf(req), idOf(id), textOf(layout));
  }

  @Get('customers/:id/purchases')
  @RequirePermission(P.customersRead, MODULE)
  @ApiOperation({ summary: 'The purchases of one customer' })
  purchases(@Req() req: HttpReq, @Param('id') id: string, @Query('page') page?: string) {
    return this.sales.purchasesOf(actorOf(req), idOf(id), numberOf(page) ?? 1);
  }
}
