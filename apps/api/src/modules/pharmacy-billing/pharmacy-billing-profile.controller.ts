import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { PharmacyRateLimitGuard } from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { PHARMACY_PERMISSION } from '../pharmacy-stock/pharmacy-stock.config';
import { PharmacyBillingProfileService } from './pharmacy-billing-profile.service';
import { MODULE, actorOf, idOf, type HttpReq } from './pharmacy-billing.http';
import { NotSensitive } from '../activity/activity.decorators';

/**
 * Pharmacy P8: the business profile (legal name, address, GSTIN, number formats, drug licences) and the billing
 * settings. Reading needs pharmacy.settings.write or pharmacy.sales.read; changing needs pharmacy.settings.write.
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyBillingProfileController {
  constructor(private readonly profile: PharmacyBillingProfileService) {}

  @Get('profile')
  @NotSensitive()
  @RequireAnyPermission([
    { code: PHARMACY_PERMISSION.settingsWrite, module: MODULE.module },
    { code: PHARMACY_PERMISSION.salesRead, module: MODULE.module },
  ])
  @ApiOperation({ summary: 'The business profile of this branch and the hospital default' })
  get(@Req() req: HttpReq) {
    return this.profile.get(actorOf(req));
  }

  @Put('profile')
  @HttpCode(200)
  @RequirePermission(PHARMACY_PERMISSION.settingsWrite, MODULE)
  @ApiOperation({ summary: 'Save the business profile of a branch (or the hospital default)' })
  put(@Req() req: HttpReq, @Body() body: unknown) {
    return this.profile.put(actorOf(req), body);
  }

  @Post('profile/number-preview')
  @HttpCode(200)
  @RequirePermission(PHARMACY_PERMISSION.settingsWrite, MODULE)
  @ApiOperation({ summary: 'Show what the bill, credit note and receipt number formats look like' })
  preview(@Req() req: HttpReq, @Body() body: unknown) {
    return this.profile.preview(actorOf(req), body);
  }

  @Post('profile/:profileId/licences')
  @HttpCode(201)
  @RequirePermission(PHARMACY_PERMISSION.settingsWrite, MODULE)
  @ApiOperation({ summary: 'Add a drug licence number to a business profile' })
  addLicence(@Req() req: HttpReq, @Param('profileId') profileId: string, @Body() body: unknown) {
    return this.profile.addLicence(actorOf(req), idOf(profileId), body);
  }

  @Patch('profile/licences/:id')
  @RequirePermission(PHARMACY_PERMISSION.settingsWrite, MODULE)
  @ApiOperation({ summary: 'Change or switch off a drug licence (never deleted)' })
  changeLicence(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.profile.changeLicence(actorOf(req), idOf(id), body);
  }

  @Get('billing-settings')
  @NotSensitive()
  @RequireAnyPermission([
    { code: PHARMACY_PERMISSION.settingsWrite, module: MODULE.module },
    { code: PHARMACY_PERMISSION.salesWrite, module: MODULE.module },
    { code: PHARMACY_PERMISSION.salesRead, module: MODULE.module },
  ])
  @ApiOperation({ summary: 'Rounding, GST on discount, print paper and text width' })
  getSettings(@Req() req: HttpReq) {
    return this.profile.getSettings(actorOf(req));
  }

  @Put('billing-settings')
  @HttpCode(200)
  @RequirePermission(PHARMACY_PERMISSION.settingsWrite, MODULE)
  @ApiOperation({ summary: 'Change the billing settings (only the fields sent)' })
  putSettings(@Req() req: HttpReq, @Body() body: unknown) {
    return this.profile.putSettings(actorOf(req), body);
  }
}
