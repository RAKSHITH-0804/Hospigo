import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { PharmacyRateLimitGuard } from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { PHARMACY_PERMISSION as P } from '../pharmacy-stock/pharmacy-stock.config';
import { MODULE, actorOf, idOf, numberOf, textOf, type HttpReq } from './pharmacy-billing.http';
import { PharmacyOffersService } from './pharmacy-offers.service';
import { NotSensitive } from '../activity/activity.decorators';

/** Pharmacy Part 13: the offers (pharmacy.offers.manage). Offers are switched off, never deleted. */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy/offers')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyOffersController {
  constructor(private readonly offers: PharmacyOffersService) {}

  @Get()
  @NotSensitive()
  @RequirePermission(P.offersManage, MODULE)
  @ApiOperation({ summary: 'The offers (filter active or not)' })
  list(@Req() req: HttpReq, @Query('active') active?: string, @Query('page') page?: string) {
    return this.offers.list(actorOf(req), { active: textOf(active), page: numberOf(page) ?? 1 });
  }

  @Post()
  @HttpCode(201)
  @RequirePermission(P.offersManage, MODULE)
  @ApiOperation({
    summary: 'Create an offer (percent or amount, dates, items, automatic or coupon, limits)',
  })
  create(@Req() req: HttpReq, @Body() body: unknown) {
    return this.offers.create(actorOf(req), body);
  }

  @Get(':id')
  @NotSensitive()
  @RequirePermission(P.offersManage, MODULE)
  @ApiOperation({ summary: 'One offer with how often it was used' })
  one(@Req() req: HttpReq, @Param('id') id: string) {
    return this.offers.get(actorOf(req), idOf(id));
  }

  @Put(':id')
  @HttpCode(200)
  @RequirePermission(P.offersManage, MODULE)
  @ApiOperation({
    summary: 'Change an offer (after it was used only name, dates, limits and on/off may change)',
  })
  update(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.offers.update(actorOf(req), idOf(id), body);
  }
}
