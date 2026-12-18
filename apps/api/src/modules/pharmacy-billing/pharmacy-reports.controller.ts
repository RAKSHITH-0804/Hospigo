import { Controller, Get, Query, Req, Res, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import {
  PharmacyRateClass,
  PharmacyRateLimitGuard,
} from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { PHARMACY_PERMISSION as P } from '../pharmacy-stock/pharmacy-stock.config';
import { MODULE, actorOf, numberOf, textOf, type HttpReq } from './pharmacy-billing.http';
import { PharmacyReportsService } from './pharmacy-reports.service';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';

type HttpRes = { setHeader: (name: string, value: string) => unknown };
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const HOME = [
  P.salesRead,
  P.stockRead,
  P.mastersRead,
  P.creditSettle,
  P.shiftUse,
  P.shiftReview,
].map((code) => ({ code, module: MODULE.module }));

/**
 * Pharmacy Part 18: the reports (pharmacy.reports.read, admin) and the home summary (each block only for those who may
 * see it). The Schedule H1 and X register needs pharmacy.register.read. Hospital staff outside the pharmacy hold none.
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyReportsController {
  constructor(private readonly reports: PharmacyReportsService) {}

  private q(from?: string, to?: string, page?: string) {
    return { from: textOf(from), to: textOf(to), page: numberOf(page) ?? 1 };
  }

  @Get('home-summary')
  @NotSensitive()
  @RequireAnyPermission(HOME)
  @ApiOperation({ summary: 'The numbers of the Pharmacy home (only what the caller may see)' })
  home(@Req() req: HttpReq) {
    return this.reports.home(actorOf(req));
  }

  @Get('reports/daily-sales')
  @NotSensitive()
  @RequirePermission(P.reportsRead, MODULE)
  @ApiOperation({ summary: 'Sales per day with discount, GST, round-off, returns and the net' })
  daily(
    @Req() req: HttpReq,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
  ) {
    return this.reports.dailySales(actorOf(req), this.q(from, to, page));
  }

  @Get('reports/day-collection')
  @NotSensitive()
  @RequirePermission(P.reportsRead, MODULE)
  @ApiOperation({
    summary:
      'Money taken at the counter in one day, by person: cash, UPI, on credit, sold, returns, net',
  })
  dayCollection(
    @Req() req: HttpReq,
    @Query('date') date?: string,
    @Query('userId') userId?: string,
  ) {
    return this.reports.dayCollection(actorOf(req), { date: textOf(date), userId: textOf(userId) });
  }

  @Get('reports/day-collection/export')
  @AuditRead('PHARMACY_REPORT_EXPORT', 'PHARMACY_REPORT', 'EXPORT')
  @PharmacyRateClass('export')
  @RequirePermission(P.reportsRead, MODULE)
  @ApiOperation({ summary: 'The day collection as an Excel file' })
  async dayCollectionExport(
    @Req() req: HttpReq,
    @Res({ passthrough: true }) res: HttpRes,
    @Query('date') date?: string,
    @Query('userId') userId?: string,
  ) {
    const bytes = await this.reports.dayCollectionXlsx(actorOf(req), {
      date: textOf(date),
      userId: textOf(userId),
    });
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', 'attachment; filename="pharmacy-day-collection.xlsx"');
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(bytes);
  }

  @Get('reports/payment-modes')
  @NotSensitive()
  @RequirePermission(P.reportsRead, MODULE)
  @ApiOperation({ summary: 'Money taken, dues taken and refunds paid, per payment mode' })
  modes(@Req() req: HttpReq, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.byPaymentMode(actorOf(req), this.q(from, to));
  }

  @Get('reports/gst-summary')
  @NotSensitive()
  @RequirePermission(P.reportsRead, MODULE)
  @ApiOperation({
    summary: 'GST by rate for filing: bills less credit notes, CGST and SGST halves',
  })
  gst(@Req() req: HttpReq, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.gstSummary(actorOf(req), this.q(from, to));
  }

  @Get('reports/gst-summary/export')
  @AuditRead('PHARMACY_REPORT_EXPORT', 'PHARMACY_REPORT', 'EXPORT')
  @PharmacyRateClass('export')
  @RequirePermission(P.reportsRead, MODULE)
  @ApiOperation({ summary: 'The GST summary as an Excel file' })
  async gstExport(
    @Req() req: HttpReq,
    @Res({ passthrough: true }) res: HttpRes,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const bytes = await this.reports.gstSummaryXlsx(actorOf(req), this.q(from, to));
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', 'attachment; filename="pharmacy-gst-summary.xlsx"');
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(bytes);
  }

  @Get('reports/returns')
  @NotSensitive()
  @RequirePermission(P.reportsRead, MODULE)
  @ApiOperation({ summary: 'Credit notes with reason, value and refund' })
  returns(
    @Req() req: HttpReq,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
  ) {
    return this.reports.returnsReport(actorOf(req), this.q(from, to, page));
  }

  @Get('reports/discounts')
  @NotSensitive()
  @RequirePermission(P.reportsRead, MODULE)
  @ApiOperation({ summary: 'Bills with a discount: the offer or the reason typed, and who billed' })
  discounts(
    @Req() req: HttpReq,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
  ) {
    return this.reports.discountsReport(actorOf(req), this.q(from, to, page));
  }

  @Get('reports/price-changes')
  @NotSensitive()
  @RequirePermission(P.reportsRead, MODULE)
  @ApiOperation({ summary: 'Prices changed at the counter: original, new, reason, user' })
  priceChanges(
    @Req() req: HttpReq,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
  ) {
    return this.reports.priceChanges(actorOf(req), this.q(from, to, page));
  }

  @Get('reports/register')
  @AuditRead('PHARMACY_REGISTER_VIEW', 'PHARMACY_REPORT')
  @RequirePermission(P.registerRead, MODULE)
  @ApiOperation({ summary: 'The Schedule H1 and X register' })
  register(
    @Req() req: HttpReq,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
  ) {
    return this.reports.register(actorOf(req), this.q(from, to, page));
  }

  @Get('reports/stock-value')
  @NotSensitive()
  @RequirePermission(P.reportsRead, MODULE)
  @ApiOperation({ summary: 'Stock on the shelf at cost and at MRP, expired stock apart' })
  stockValue(@Req() req: HttpReq, @Query('page') page?: string) {
    return this.reports.stockValue(actorOf(req), { page: numberOf(page) ?? 1 });
  }
}
