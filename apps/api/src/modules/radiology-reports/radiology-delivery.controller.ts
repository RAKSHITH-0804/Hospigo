import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, type HttpReq } from '../radiology-core/radiology-actor';
import {
  RadiologyRateClass,
  RadiologyRateLimitGuard,
} from '../radiology-core/radiology-rate-limit.guard';
import {
  RADIOLOGY_CONFIG as C,
  RADIOLOGY_MODULE_CODE as MODULE,
  RADIOLOGY_PERMISSION as P,
} from '../radiology-core/radiology.config';
import { RadiologyDeliveryService } from './radiology-delivery.service';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';

function idOf(value: string): string {
  if (!C.idPattern.test(value)) {
    throw new BadRequestException('id is not valid');
  }
  return value;
}

function positiveInt(raw: string | undefined, fallback: number, max: number): number {
  const n = Number(raw);
  return !raw || !Number.isInteger(n) || n < 1 ? fallback : Math.min(n, max);
}

const SEE_REPORTS = [
  { code: P.reportRead, module: MODULE },
  { code: P.reportUpload, module: MODULE },
];

/** Radiology R6: the doctor's view of a visit's scans and the sending of a report to the patient. */
@ApiTags('radiology')
@ApiBearerAuth()
@Controller('radiology')
@UseGuards(RadiologyRateLimitGuard)
@TokenKinds('HOSPITAL')
export class RadiologyDeliveryController {
  constructor(private readonly delivery: RadiologyDeliveryService) {}

  @Get('visits/:id/studies')
  @AuditRead('VISIT_SCANS_VIEW', 'OPD_VISIT')
  @RequireAnyPermission(SEE_REPORTS)
  @ApiOperation({
    summary:
      'The scans of one visit with the current report of each (a doctor sees only their own visits)',
  })
  forVisit(@Req() req: HttpReq, @Param('id') id: string) {
    return this.delivery.forVisit(actorOf(req), idOf(id));
  }

  @Get('patients/:patientId/reports')
  @AuditRead('PATIENT_SCAN_REPORTS_VIEW', 'PATIENT')
  @RequirePermission(P.reportRead, { module: MODULE })
  @ApiOperation({
    summary:
      "One patient's scans and reports across all visits and reception orders of the branch (the patient page's Reports tab; also needs the right to read the patient registry)",
  })
  forPatient(
    @Req() req: HttpReq,
    @Param('patientId') patientId: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.delivery.forPatient(actorOf(req), idOf(patientId), {
      page: positiveInt(page, 1, Number.MAX_SAFE_INTEGER),
      pageSize: positiveInt(pageSize, C.listDefaultPageSize, C.listMaxPageSize),
    });
  }

  @Get('notices')
  @NotSensitive()
  @RequirePermission(P.reportRead, { module: MODULE })
  @ApiOperation({
    summary:
      'The doctor\'s "New scan report" indicator: unseen reports of the doctor\'s own visits (a count and the visits)',
  })
  notices(@Req() req: HttpReq) {
    return this.delivery.notices(actorOf(req));
  }

  @Post('reports/:id/share')
  @HttpCode(201)
  @RadiologyRateClass('share')
  @RequirePermission(P.reportShare, { module: MODULE })
  @ApiOperation({
    summary:
      'Tell the patient on WhatsApp that the report is ready (dev driver only; no phone number is stored; not again within a minute)',
  })
  share(@Req() req: HttpReq, @Param('id') id: string) {
    return this.delivery.share(actorOf(req), idOf(id));
  }
}
