import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotSensitive } from '../activity/activity.decorators';
import { AuthenticatedOnly } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import type { AccessClaims, HqAccessClaims } from '../auth/token.types';
import { IMPORT_LIMITS, XLSX_CONTENT_TYPE } from '../imports/import.config';
import { ImportUploadInterceptor } from '../imports/imports.controller';
import { IndigoImportsService } from './indigo-imports.service';

type HttpReq = { auth?: AccessClaims };
type HttpRes = { setHeader: (name: string, value: string) => unknown };
const hqId = (req: HttpReq): string => (req.auth as HqAccessClaims).userId;

const ID = /^[A-Za-z0-9_-]{1,64}$/;
function idOf(value: string): string {
  if (!ID.test(value)) {
    throw new BadRequestException('invalid id');
  }
  return value;
}
function positiveInt(raw: string | undefined, fallback: number, max: number): number {
  const n = Number(raw);
  return !raw || !Number.isInteger(n) || n < 1 ? fallback : Math.min(n, max);
}

/**
 * Indigo's "Data upload" for one hospital: the hospital's own Excel upload (same template, preview, exceptions,
 * approve and post) run by an Indigo person. HQ permission `hq.upload`, the hospital in the person's scope, master
 * data lists only (an allow-list in code). Nothing here reads a patient.
 */
@ApiTags('indigo-console')
@ApiBearerAuth()
@Controller('indigo/hospitals/:hospitalId/imports')
@TokenKinds('HQ')
export class IndigoImportsController {
  constructor(private readonly uploads: IndigoImportsService) {}

  @Get('readiness')
  @NotSensitive()
  @AuthenticatedOnly()
  @ApiOperation({
    summary: 'The lists HQ may upload and what the hospital already holds (counts only)',
  })
  readiness(@Req() req: HttpReq, @Param('hospitalId') hospitalId: string) {
    return this.uploads.readiness(hqId(req), idOf(hospitalId));
  }

  @Get('templates/:type')
  @NotSensitive()
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'A sample Excel file for one list' })
  async template(
    @Req() req: HttpReq,
    @Param('hospitalId') hospitalId: string,
    @Param('type') type: string,
    @Res({ passthrough: true }) res: HttpRes,
  ) {
    const bytes = await this.uploads.template(hqId(req), idOf(hospitalId), type);
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${type.toLowerCase()}-template.xlsx"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(bytes);
  }

  @Post(':type/upload')
  @HttpCode(202)
  @AuthenticatedOnly()
  @UseInterceptors(ImportUploadInterceptor)
  @ApiOperation({ summary: 'Upload an Excel file for the hospital (read in the background)' })
  upload(
    @Req() req: HttpReq,
    @Param('hospitalId') hospitalId: string,
    @Param('type') type: string,
    @UploadedFile() file: { buffer?: Buffer; originalname?: string } | undefined,
  ) {
    return this.uploads.upload(hqId(req), idOf(hospitalId), type, file);
  }

  @Get()
  @NotSensitive()
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'The upload batches of the hospital, newest first' })
  list(
    @Req() req: HttpReq,
    @Param('hospitalId') hospitalId: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.uploads.list(hqId(req), idOf(hospitalId), {
      page: positiveInt(page, 1, Number.MAX_SAFE_INTEGER),
      pageSize: positiveInt(
        pageSize,
        IMPORT_LIMITS.listDefaultPageSize,
        IMPORT_LIMITS.listMaxPageSize,
      ),
    });
  }

  @Get(':id')
  @NotSensitive()
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'One batch and its status' })
  one(@Req() req: HttpReq, @Param('hospitalId') hospitalId: string, @Param('id') id: string) {
    return this.uploads.one(hqId(req), idOf(hospitalId), idOf(id));
  }

  @Get(':id/rows')
  @NotSensitive()
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'The rows of a batch (EXCEPTION lists the problems)' })
  rows(
    @Req() req: HttpReq,
    @Param('hospitalId') hospitalId: string,
    @Param('id') id: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    if (status !== undefined && !['EXCEPTION', 'VALID', 'POSTED'].includes(status)) {
      throw new BadRequestException('status must be EXCEPTION, VALID or POSTED');
    }
    return this.uploads.rows(hqId(req), idOf(hospitalId), idOf(id), {
      status: status as 'EXCEPTION' | 'VALID' | 'POSTED' | undefined,
      page: positiveInt(page, 1, Number.MAX_SAFE_INTEGER),
      pageSize: positiveInt(
        pageSize,
        IMPORT_LIMITS.rowsDefaultPageSize,
        IMPORT_LIMITS.listMaxPageSize,
      ),
    });
  }

  @Post(':id/approve')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Approve a previewed batch (rows with problems stay out)' })
  approve(@Req() req: HttpReq, @Param('hospitalId') hospitalId: string, @Param('id') id: string) {
    return this.uploads.approve(hqId(req), idOf(hospitalId), idOf(id));
  }

  @Post(':id/post')
  @HttpCode(202)
  @AuthenticatedOnly()
  @ApiOperation({
    summary: 'Save an approved batch to the masters (all or nothing, in the background)',
  })
  post(@Req() req: HttpReq, @Param('hospitalId') hospitalId: string, @Param('id') id: string) {
    return this.uploads.post(hqId(req), idOf(hospitalId), idOf(id));
  }

  @Post(':id/credentials')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({
    summary:
      'The one-time passwords of an uploaded staff list: shown once to the person who uploaded, then gone (410)',
  })
  credentials(
    @Req() req: HttpReq,
    @Param('hospitalId') hospitalId: string,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: HttpRes,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.uploads.credentials(hqId(req), idOf(hospitalId), idOf(id));
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Cancel a batch that has not been posted' })
  cancel(@Req() req: HttpReq, @Param('hospitalId') hospitalId: string, @Param('id') id: string) {
    return this.uploads.cancel(hqId(req), idOf(hospitalId), idOf(id));
  }
}
