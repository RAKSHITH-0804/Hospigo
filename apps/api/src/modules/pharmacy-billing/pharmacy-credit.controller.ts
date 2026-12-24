import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import {
  PharmacyRateClass,
  PharmacyRateLimitGuard,
} from '../pharmacy-stock/pharmacy-rate-limit.guard';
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
import { PharmacyCreditService } from './pharmacy-credit.service';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';

type HttpRes = { setHeader: (name: string, value: string) => unknown };
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DUES_READ = [
  { code: P.creditSettle, module: MODULE.module },
  { code: P.salesRead, module: MODULE.module },
];

/**
 * Pharmacy Part 12: customers, credit and dues. Reading customers needs pharmacy.customers.read; adding or changing one
 * (and marking credit) needs pharmacy.customers.write (admin). Taking money against dues needs pharmacy.credit.settle.
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyCreditController {
  constructor(private readonly credit: PharmacyCreditService) {}

  @Get('customers')
  @NotSensitive()
  @RequirePermission(P.customersRead, MODULE)
  @ApiOperation({
    summary: 'Pharmacy customers (search by name or phone, filter by type or credit)',
  })
  list(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('type') type?: string,
    @Query('credit') credit?: string,
    @Query('page') page?: string,
  ) {
    return this.credit.listCustomers(actorOf(req), {
      q: textOf(q),
      type: textOf(type),
      credit: textOf(credit),
      page: numberOf(page) ?? 1,
    });
  }

  @Post('customers')
  @HttpCode(201)
  @RequirePermission(P.customersWrite, MODULE)
  @ApiOperation({
    summary: 'Add a customer (staff, IPD patient, OPD patient or walk-in); mark credit',
  })
  create(@Req() req: HttpReq, @Body() body: unknown) {
    return this.credit.createCustomer(actorOf(req), body);
  }

  @Get('customers/staff-search')
  @NotSensitive()
  @RequirePermission(P.customersWrite, MODULE)
  @ApiOperation({
    summary:
      'Find a staff member to add as a customer (name and staff code only, active people of this branch)',
  })
  staffSearch(@Req() req: HttpReq, @Query('q') q?: string) {
    return this.credit.searchStaff(actorOf(req), textOf(q));
  }

  @Get('customers/:id')
  @AuditRead('PHARMACY_CUSTOMER_VIEW', 'PHARMACY_CUSTOMER')
  @RequirePermission(P.customersRead, MODULE)
  @ApiOperation({ summary: 'One customer with what they owe' })
  one(@Req() req: HttpReq, @Param('id') id: string) {
    return this.credit.getCustomer(actorOf(req), idOf(id));
  }

  @Patch('customers/:id')
  @RequirePermission(P.customersWrite, MODULE)
  @ApiOperation({ summary: 'Change a customer: details, credit allowed, credit limit, switch off' })
  patch(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.credit.patchCustomer(actorOf(req), idOf(id), body);
  }

  @Get('dues')
  @NotSensitive()
  @RequireAnyPermission(DUES_READ)
  @ApiOperation({ summary: 'Customers who owe this branch money, with how old it is' })
  dues(@Req() req: HttpReq, @Query('page') page?: string) {
    return this.credit.dues(actorOf(req), numberOf(page) ?? 1);
  }

  @Get('dues/export')
  @AuditRead('PHARMACY_DUES_EXPORT', 'PHARMACY_CUSTOMER', 'EXPORT')
  @PharmacyRateClass('export')
  @RequirePermission(P.salesRead, MODULE)
  @ApiOperation({ summary: 'The dues as an Excel file (for example staff dues for payroll)' })
  async export(@Req() req: HttpReq, @Res({ passthrough: true }) res: HttpRes) {
    const bytes = await this.credit.exportDues(actorOf(req));
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', 'attachment; filename="pharmacy-dues.xlsx"');
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(bytes);
  }

  @Get('dues/receipts/:id')
  @AuditRead('PHARMACY_RECEIPT_VIEW', 'PHARMACY_RECEIPT')
  @RequireAnyPermission(DUES_READ)
  @ApiOperation({ summary: 'One dues receipt (for printing)' })
  receipt(@Req() req: HttpReq, @Param('id') id: string) {
    return this.credit.receipt(actorOf(req), idOf(id));
  }

  @Post('dues/settle')
  @HttpCode(201)
  @RequirePermission(P.creditSettle, MODULE)
  @ApiOperation({
    summary: "Take a payment against a customer's dues (oldest bill first). Idempotency-Key.",
  })
  settle(@Req() req: HttpReq, @Body() body: unknown, @Headers(C.keyHeader) key?: string) {
    return this.credit.settle(actorOf(req), body, keyOf(key));
  }

  @Get('dues/:customerId')
  @AuditRead('PHARMACY_DUES_VIEW', 'PHARMACY_CUSTOMER')
  @RequireAnyPermission(DUES_READ)
  @ApiOperation({ summary: 'The open bills and receipts of one customer' })
  duesOf(@Req() req: HttpReq, @Param('customerId') customerId: string) {
    return this.credit.duesOf(actorOf(req), idOf(customerId));
  }
}
