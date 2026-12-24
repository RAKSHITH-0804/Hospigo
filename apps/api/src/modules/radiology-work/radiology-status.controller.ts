import { Controller, Get, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, positiveInt, type HttpReq } from '../radiology-core/radiology-actor';
import {
  RADIOLOGY_CONFIG as C,
  RADIOLOGY_MODULE_CODE as MODULE,
  RADIOLOGY_PERMISSION as P,
} from '../radiology-core/radiology.config';
import { RadiologyStatusService } from './radiology-status.service';
import { NotSensitive } from '../activity/activity.decorators';

/** The reception's read-only scan status list. It has no route that changes anything. */
@ApiTags('radiology')
@ApiBearerAuth()
@Controller('radiology/status')
@TokenKinds('HOSPITAL')
export class RadiologyStatusController {
  constructor(private readonly status: RadiologyStatusService) {}

  @Get()
  @NotSensitive()
  @RequirePermission(P.statusRead, { module: MODULE })
  @ApiOperation({
    summary:
      'Scans of the active branch and where each stands, with whether the report reached the patient (status chips, q, doctorId, sort=date_asc|date_desc, paged)',
  })
  list(
    @Req() req: HttpReq,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('doctorId') doctorId?: string,
    @Query('sort') sort?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.status.list(actorOf(req), {
      status: typeof status === 'string' ? status : undefined,
      q: typeof q === 'string' ? q : undefined,
      doctorId: typeof doctorId === 'string' ? doctorId : undefined,
      sort: typeof sort === 'string' ? sort : undefined,
      page: positiveInt(page, 1, Number.MAX_SAFE_INTEGER),
      pageSize: positiveInt(pageSize, C.listDefaultPageSize, C.listMaxPageSize),
    });
  }
}
