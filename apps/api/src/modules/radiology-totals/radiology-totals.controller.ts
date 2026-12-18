import { Controller, Get, Query, Req, Res, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, type HttpReq } from '../radiology-core/radiology-actor';
import {
  RadiologyRateClass,
  RadiologyRateLimitGuard,
} from '../radiology-core/radiology-rate-limit.guard';
import {
  RADIOLOGY_MODULE_CODE as MODULE,
  RADIOLOGY_PERMISSION as P,
} from '../radiology-core/radiology.config';
import { RadiologyTotalsService } from './radiology-totals.service';
import { AuditRead } from '../activity/activity.decorators';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Radiology R7: sales and totals. Admin only: every route here needs radiology.reports.read. */
@ApiTags('radiology')
@ApiBearerAuth()
@Controller('radiology/reports/summary')
@UseGuards(RadiologyRateLimitGuard)
@TokenKinds('HOSPITAL')
export class RadiologyTotalsController {
  constructor(private readonly totals: RadiologyTotalsService) {}

  @Get()
  @AuditRead('RADIOLOGY_TOTALS_VIEW', 'RADIOLOGY_REPORT')
  @RequirePermission(P.reportsRead, { module: MODULE })
  @ApiOperation({
    summary:
      'Scans, sales, refunds, turnaround and low stock for a range of days (from, to: YYYY-MM-DD)',
  })
  summary(@Req() req: HttpReq, @Query('from') from?: string, @Query('to') to?: string) {
    return this.totals.summary(actorOf(req), {
      from: typeof from === 'string' ? from : undefined,
      to: typeof to === 'string' ? to : undefined,
    });
  }

  @Get('export')
  @AuditRead('RADIOLOGY_TOTALS_EXPORT', 'RADIOLOGY_REPORT', 'EXPORT')
  @RadiologyRateClass('export')
  @RequirePermission(P.reportsRead, { module: MODULE })
  @ApiOperation({ summary: 'The same totals as an Excel file' })
  async export(
    @Req() req: HttpReq,
    @Res({ passthrough: true }) res: { setHeader: (name: string, value: string) => unknown },
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const bytes = await this.totals.exportXlsx(actorOf(req), {
      from: typeof from === 'string' ? from : undefined,
      to: typeof to === 'string' ? to : undefined,
    });
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', 'attachment; filename="radiology-totals.xlsx"');
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(bytes);
  }
}
