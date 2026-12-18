import {
  BadRequestException,
  Body,
  CallHandler,
  Controller,
  ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  NestInterceptor,
  Param,
  PayloadTooLargeException,
  Post,
  Put,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, type HttpReq } from '../radiology-core/radiology-actor';
import {
  RadiologyRateClass,
  RadiologyRateLimitGuard,
} from '../radiology-core/radiology-rate-limit.guard';
import { radiologyError, RadiologyErrorCode } from '../radiology-core/radiology-errors';
import {
  RADIOLOGY_CONFIG as C,
  RADIOLOGY_MODULE_CODE as MODULE,
  RADIOLOGY_PERMISSION as P,
  REPORT_LIMITS,
} from '../radiology-core/radiology.config';
import { RadiologyReportsService, type UploadedFile as Upload } from './radiology-reports.service';
import { AuditRead } from '../activity/activity.decorators';

function idOf(value: string): string {
  if (!C.idPattern.test(value)) {
    throw new BadRequestException('id is not valid');
  }
  return value;
}

/**
 * The upload reader: one file in the field "file" (and the text field "reason" for a replacement), kept in memory. A
 * file bigger than the limit is stopped while it is being read, and answered like any other refusal of the file.
 */
const ReadOneReport = FileInterceptor('file', {
  limits: { fileSize: REPORT_LIMITS.maxBytes + 1, files: 1, fields: 1, parts: 3 },
});

@Injectable()
export class ReportUploadInterceptor extends ReadOneReport implements NestInterceptor {
  override async intercept(context: ExecutionContext, next: CallHandler) {
    try {
      return await super.intercept(context, next);
    } catch (error) {
      if (error instanceof PayloadTooLargeException) {
        throw radiologyError(400, RadiologyErrorCode.INVALID, { field: 'file', reason: 'TOO_BIG' });
      }
      throw error;
    }
  }
}

const READ_REPORT = [
  { code: P.reportRead, module: MODULE },
  { code: P.reportUpload, module: MODULE },
];

/** Radiology R5: upload, replace, list the versions of, and open a report. */
@ApiTags('radiology')
@ApiBearerAuth()
@Controller('radiology')
@UseGuards(RadiologyRateLimitGuard)
@TokenKinds('HOSPITAL')
export class RadiologyReportsController {
  constructor(private readonly reports: RadiologyReportsService) {}

  @Post('studies/:id/report')
  @HttpCode(201)
  @RadiologyRateClass('upload')
  @RequirePermission(P.reportUpload, { module: MODULE })
  @UseInterceptors(ReportUploadInterceptor)
  @ApiOperation({
    summary: 'Upload the first report of a finished scan (Word .docx or PDF, field "file")',
  })
  upload(@Req() req: HttpReq, @Param('id') id: string, @UploadedFile() file: Upload) {
    return this.reports.upload(actorOf(req), idOf(id), file);
  }

  @Put('studies/:id/report')
  @HttpCode(200)
  @RadiologyRateClass('upload')
  @RequirePermission(P.reportVersion, { module: MODULE })
  @UseInterceptors(ReportUploadInterceptor)
  @ApiOperation({
    summary:
      'Upload a new version of the report file (radiologist or technician; the old versions are kept; the uploader and a reason are recorded)',
  })
  replace(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @UploadedFile() file: Upload,
    @Body() body: { reason?: unknown },
  ) {
    return this.reports.replace(actorOf(req), idOf(id), file, body?.reason);
  }

  @Post('studies/:id/report/typed')
  @HttpCode(201)
  @RadiologyRateClass('upload')
  @RequirePermission(P.reportReplace, { module: MODULE })
  @ApiOperation({
    summary:
      'Type the first report of a finished scan: Findings and Impression (the radiologist only; no file is made)',
  })
  typedFirst(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.reports.typedFirst(actorOf(req), idOf(id), body);
  }

  @Put('studies/:id/report/typed')
  @HttpCode(200)
  @RadiologyRateClass('upload')
  @RequirePermission(P.reportReplace, { module: MODULE })
  @ApiOperation({
    summary:
      'Edit the typed report as a new version (the radiologist only; the old versions are kept; a reason is recorded)',
  })
  typedReplace(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.reports.typedReplace(actorOf(req), idOf(id), body);
  }

  @Get('studies/:id/reports')
  @AuditRead('SCAN_REPORT_VERSIONS_VIEW', 'SCAN_REPORT')
  @RequireAnyPermission(READ_REPORT)
  @ApiOperation({ summary: 'The versions of the report of a scan, newest first' })
  versions(@Req() req: HttpReq, @Param('id') id: string) {
    return this.reports.versions(actorOf(req), idOf(id));
  }

  @Get('reports/:id/print-data')
  @AuditRead('SCAN_REPORT_PRINT', 'SCAN_REPORT', 'PRINT')
  @RequirePermission(P.reportRead, { module: MODULE })
  @ApiOperation({
    summary:
      'The text and the details a typed report prints with (the letterhead copy and the editor). Every opening is logged.',
  })
  printData(@Req() req: HttpReq, @Param('id') id: string) {
    return this.reports.printData(actorOf(req), idOf(id));
  }

  @Get('reports/:id/file')
  @AuditRead('SCAN_REPORT_DOWNLOAD', 'SCAN_REPORT', 'DOWNLOAD')
  @RequirePermission(P.reportRead, { module: MODULE })
  @ApiOperation({
    summary:
      'The report file: a PDF opens in the browser, a Word file is downloaded. Every opening is logged.',
  })
  async file(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: { set: (headers: Record<string, string>) => void },
  ) {
    const found = await this.reports.open(actorOf(req), idOf(id));
    res.set({
      'Content-Type': found.contentType,
      ...(found.sizeBytes === null ? {} : { 'Content-Length': String(found.sizeBytes) }),
      'Content-Disposition': `${found.inline ? 'inline' : 'attachment'}; filename="${found.filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      // a PDF shown in the browser is shown as a document only: nothing in it can run or load anything
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    return new StreamableFile(found.stream);
  }
}
