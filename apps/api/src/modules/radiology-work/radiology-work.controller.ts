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
import { actorOf, positiveInt, type HttpReq } from '../radiology-core/radiology-actor';
import {
  RADIOLOGY_CONFIG as C,
  RADIOLOGY_MODULE_CODE as MODULE,
  RADIOLOGY_PERMISSION as P,
} from '../radiology-core/radiology.config';
import { RadiologyWorkService } from './radiology-work.service';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';

function idOf(value: string): string {
  if (!C.idPattern.test(value)) {
    throw new BadRequestException('id is not valid');
  }
  return value;
}

/**
 * Anyone who works on or reports a scan may read the list; only the technician's code changes it. Reading a report (the
 * doctor's code) does NOT open this list: a doctor sees the scans of their own visits through /radiology/visits/:id/studies.
 */
const READ_WORK = [
  { code: P.worklistRead, module: MODULE },
  { code: P.reportUpload, module: MODULE },
];

/** Radiology R4: the technician's work list and the steps of a scan. */
@ApiTags('radiology')
@ApiBearerAuth()
@Controller('radiology/studies')
@TokenKinds('HOSPITAL')
export class RadiologyWorkController {
  constructor(private readonly work: RadiologyWorkService) {}

  @Get()
  @NotSensitive()
  @RequireAnyPermission(READ_WORK)
  @ApiOperation({
    summary:
      'Paid scans of the active branch, oldest first (status=BILLED,IN_PROGRESS by default; q searches scan, name, UHID, bill and receipt number; sort=date_asc|date_desc)',
  })
  list(
    @Req() req: HttpReq,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('sort') sort?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.work.list(actorOf(req), {
      status: typeof status === 'string' ? status : undefined,
      q: typeof q === 'string' ? q : undefined,
      sort: typeof sort === 'string' ? sort : undefined,
      page: positiveInt(page, 1, Number.MAX_SAFE_INTEGER),
      pageSize: positiveInt(pageSize, C.listDefaultPageSize, C.listMaxPageSize),
    });
  }

  @Get(':id')
  @AuditRead('SCAN_VIEW', 'SCAN')
  @RequireAnyPermission(READ_WORK)
  @ApiOperation({ summary: 'One scan with the contrast and film used' })
  one(@Req() req: HttpReq, @Param('id') id: string) {
    return this.work.one(actorOf(req), idOf(id));
  }

  @Post(':id/consent')
  @HttpCode(200)
  @RequirePermission(P.scanPerform, { module: MODULE })
  @ApiOperation({ summary: "Record the patient's consent to contrast (before the scan)" })
  consent(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.work.recordConsent(actorOf(req), idOf(id), body);
  }

  @Post(':id/start')
  @HttpCode(200)
  @RequirePermission(P.scanPerform, { module: MODULE })
  @ApiOperation({
    summary: 'Start the scan (says whether contrast is used; needs the consent first)',
  })
  start(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.work.start(actorOf(req), idOf(id), body);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @RequirePermission(P.scanPerform, { module: MODULE })
  @ApiOperation({ summary: 'Scan done: records the contrast and film used and reduces the counts' })
  complete(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.work.complete(actorOf(req), idOf(id), body);
  }
}
