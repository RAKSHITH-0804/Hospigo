import { Body, Controller, Get, HttpCode, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { PharmacyRateLimitGuard } from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { PHARMACY_PERMISSION } from '../pharmacy-stock/pharmacy-stock.config';
import { PharmacyMedicineBillingService } from './pharmacy-medicine-billing.service';
import { MODULE, actorOf, numberOf, textOf, type HttpReq } from './pharmacy-billing.http';
import { NotSensitive } from '../activity/activity.decorators';

/** Pharmacy Part 9: bulk GST and the alert lists. */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyMedicineBillingController {
  constructor(private readonly medicines: PharmacyMedicineBillingService) {}

  @Patch('medicines-gst/bulk')
  @HttpCode(200)
  @RequirePermission(PHARMACY_PERMISSION.mastersWrite, MODULE)
  @ApiOperation({ summary: 'Set one GST rate (basis points) for a chosen set of medicines' })
  bulk(@Req() req: HttpReq, @Body() body: unknown) {
    return this.medicines.bulkGst(actorOf(req), body);
  }

  @Get('alerts/missing-gst')
  @NotSensitive()
  @RequirePermission(PHARMACY_PERMISSION.mastersRead, MODULE)
  @ApiOperation({ summary: 'Active medicines without a GST rate (they cannot be sold yet)' })
  missingGst(@Req() req: HttpReq, @Query('q') q?: string, @Query('page') page?: string) {
    return this.medicines.missingGst(actorOf(req), textOf(q), numberOf(page) ?? 1);
  }

  @Get('alerts/low-stock')
  @NotSensitive()
  @RequirePermission(PHARMACY_PERMISSION.stockRead, MODULE)
  @ApiOperation({ summary: 'Medicines of this branch at or below their reorder level' })
  low(@Req() req: HttpReq, @Query('page') page?: string) {
    return this.medicines.lowStock(actorOf(req), numberOf(page) ?? 1);
  }

  @Get('alerts/near-expiry')
  @NotSensitive()
  @RequirePermission(PHARMACY_PERMISSION.stockRead, MODULE)
  @ApiOperation({
    summary: 'Batches of this branch that expire soon (or already expired) and still hold stock',
  })
  near(@Req() req: HttpReq, @Query('page') page?: string) {
    return this.medicines.nearExpiry(actorOf(req), numberOf(page) ?? 1);
  }
}
