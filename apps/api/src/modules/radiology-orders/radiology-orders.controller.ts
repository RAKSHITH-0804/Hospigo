import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { InvestigationsService } from '../opd-investigations/investigations.service';
import {
  RADIOLOGY_MODULE_CODE as MODULE,
  RADIOLOGY_PERMISSION as P,
} from '../radiology-core/radiology.config';
import { actorOf, type HttpReq } from '../radiology-core/radiology-actor';
import { RadiologyReceptionOrdersService } from './radiology-reception-orders.service';
import { NotSensitive } from '../activity/activity.decorators';

/**
 * Radiology R2: the reception list of scans the doctors ordered. It is the OPD pending list narrowed to scans
 * (a scan is a test of category RADIOLOGY), so a doctor's order, its price and its visit are the OPD ones.
 */
@ApiTags('radiology')
@ApiBearerAuth()
@Controller('radiology/orders')
@TokenKinds('HOSPITAL')
export class RadiologyOrdersController {
  constructor(
    private readonly investigations: InvestigationsService,
    private readonly receptionOrders: RadiologyReceptionOrdersService,
  ) {}

  @Get('pending')
  @NotSensitive()
  @RequirePermission(P.ordersRead, { module: MODULE })
  @ApiOperation({
    summary:
      'Visits of the active branch with scans ordered by the doctor and not yet billed, with current prices',
  })
  pending(@Req() req: HttpReq) {
    return this.investigations.listPending(actorOf(req), 'RADIOLOGY_ONLY');
  }

  @Post('reception')
  @HttpCode(201)
  @RequirePermission(P.ordersCreate, { module: MODULE })
  @ApiOperation({
    summary:
      'Raise a scan order at the reception without a consultation (another day, or an emergency): the patient, the scans, an optional referring doctor, an emergency flag. The normal bill follows.',
  })
  createReception(@Req() req: HttpReq, @Body() body: unknown) {
    return this.receptionOrders.create(actorOf(req), body);
  }
}
