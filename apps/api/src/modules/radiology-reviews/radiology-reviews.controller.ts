import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, type HttpReq } from '../radiology-core/radiology-actor';
import { RadiologyReviewsService } from './radiology-reviews.service';
import { NotSensitive } from '../activity/activity.decorators';

/** The permission of the Report review visit. It belongs to OPD (a visit), so the OPD module switch is the one checked. */
const REPORT_REVIEW_PERMISSION = 'opd.reportreview.create';

/**
 * Radiology batch 2 (item F): raise a Report review visit for a patient who returns with a ready scan report. The search
 * answers only that a report is ready (a nurse never sees the report or the scan names).
 */
@ApiTags('radiology')
@ApiBearerAuth()
@Controller('radiology/report-reviews')
@TokenKinds('HOSPITAL')
export class RadiologyReviewsController {
  constructor(private readonly reviews: RadiologyReviewsService) {}

  @Get('candidates')
  @NotSensitive()
  @RequirePermission(REPORT_REVIEW_PERMISSION, { module: 'OPD' })
  @ApiOperation({
    summary:
      'Patients with a scan report ready (search by UHID, name or phone), and whether a free Report review is possible',
  })
  candidates(@Req() req: HttpReq, @Query('q') q?: string) {
    return this.reviews.candidates(actorOf(req), typeof q === 'string' ? q : undefined);
  }

  @Post()
  @HttpCode(201)
  @RequirePermission(REPORT_REVIEW_PERMISSION, { module: 'OPD' })
  @ApiOperation({
    summary:
      'Raise a Report review visit (no token, no fee) linked to the consultation that ordered the reported scan',
  })
  create(@Req() req: HttpReq, @Body() body: unknown) {
    return this.reviews.create(actorOf(req), body);
  }
}
