import { Body, Controller, Get, Param, Put, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { AuditRead } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, idOf, type HttpReq } from './ipd-actor';
import { IpdEarlierResultsService } from './ipd-earlier-results.service';
import { IPD_MODULE, IPD_PERMISSIONS as P } from './ipd.config';

const READ = [P.admissionsRead, { module: IPD_MODULE }] as const;

/** The patient's tests and scans from before an admission (read only; also needs ipd.sheets.read). */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdEarlierResultsController {
  constructor(private readonly earlier: IpdEarlierResultsService) {}

  @Get('admissions/:id/earlier-results')
  @AuditRead('IPD_EARLIER_RESULTS_VIEW', 'IPD_ADMISSION')
  @RequirePermission(...READ)
  @ApiOperation({ summary: 'Tests and scans from before this admission, without amounts' })
  list(@Req() req: HttpReq, @Param('id') id: string, @Query('page') page?: string) {
    return this.earlier.list(actorOf(req), idOf(id), page);
  }

  @Get('admissions/:id/earlier-results/:orderId/report')
  // the radiology service writes the report's own line; the admission's line is written as well
  @AuditRead('IPD_EARLIER_REPORT_DOWNLOAD', 'IPD_ADMISSION', 'DOWNLOAD', { ownLine: true })
  @RequirePermission(...READ)
  @ApiOperation({ summary: 'The current scan report of one row of that list' })
  async report(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Param('orderId') orderId: string,
    @Res({ passthrough: true }) res: { set: (headers: Record<string, string>) => void },
  ) {
    const found = await this.earlier.report(actorOf(req), idOf(id), idOf(orderId, 'orderId'));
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

  @Put('settings/earlier-results')
  @RequirePermission(P.setupWrite, { module: IPD_MODULE })
  @ApiOperation({ summary: 'How many days back the list looks (set-up right in every branch)' })
  saveDays(@Req() req: HttpReq, @Body() body: unknown) {
    return this.earlier.saveDays(actorOf(req), body);
  }
}
