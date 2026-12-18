import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { PHARMACY_HEALTH_PERMISSION, PHARMACY_MODULE_CODE } from './pharmacy-stock.config';
import { NotSensitive } from '../activity/activity.decorators';

/**
 * Step P1-0: the Pharmacy API exists and is guarded (module switch + permission) before any stock
 * code is written. The route says nothing about the hospital: it only proves the guards.
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy')
@TokenKinds('HOSPITAL')
export class PharmacyStockController {
  @Get('health')
  @NotSensitive()
  @RequirePermission(PHARMACY_HEALTH_PERMISSION, { module: PHARMACY_MODULE_CODE })
  @ApiOperation({ summary: 'Pharmacy module is on for this branch and the caller may use it' })
  @ApiOkResponse({ schema: { example: { status: 'ok' } } })
  health(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
