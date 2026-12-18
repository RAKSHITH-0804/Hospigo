import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { AccessService } from '../access/access.service';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { PharmacyRateLimitGuard } from '../pharmacy-stock/pharmacy-rate-limit.guard';
import {
  PHARMACY_MODULE_CODE,
  PHARMACY_PERMISSION as P,
} from '../pharmacy-stock/pharmacy-stock.config';
import { MODULE, actorOf, idOf, numberOf, textOf, type HttpReq } from './pharmacy-billing.http';
import { PharmacyShiftsService } from './pharmacy-shifts.service';
import { NotSensitive } from '../activity/activity.decorators';

const USE_OR_REVIEW = [
  { code: P.shiftUse, module: MODULE.module },
  { code: P.shiftReview, module: MODULE.module },
];

/** Pharmacy Part 15: counters and shifts. Opening and closing your own shift needs pharmacy.shift.use; counters and the view of every shift need pharmacy.shift.review. */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyShiftsController {
  constructor(
    private readonly shifts: PharmacyShiftsService,
    private readonly access: AccessService,
  ) {}

  private review(req: HttpReq) {
    return this.access.can(P.shiftReview, actorOf(req).branchId, PHARMACY_MODULE_CODE);
  }

  @Get('counters')
  @NotSensitive()
  @RequireAnyPermission(USE_OR_REVIEW)
  @ApiOperation({ summary: 'The counters of this branch (and which are busy)' })
  counters(@Req() req: HttpReq) {
    return this.shifts.counters(actorOf(req));
  }

  @Post('counters')
  @HttpCode(201)
  @RequirePermission(P.shiftReview, MODULE)
  @ApiOperation({ summary: 'Add a counter' })
  addCounter(@Req() req: HttpReq, @Body() body: unknown) {
    return this.shifts.createCounter(actorOf(req), body);
  }

  @Patch('counters/:id')
  @RequirePermission(P.shiftReview, MODULE)
  @ApiOperation({ summary: 'Rename or switch off a counter (never deleted)' })
  patchCounter(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.shifts.patchCounter(actorOf(req), idOf(id), body);
  }

  @Post('shifts/open')
  @HttpCode(201)
  @RequirePermission(P.shiftUse, MODULE)
  @ApiOperation({ summary: 'Open your shift at a counter (with an opening float)' })
  open(@Req() req: HttpReq, @Body() body: unknown) {
    return this.shifts.open(actorOf(req), body);
  }

  @Get('shifts/current')
  @NotSensitive()
  @RequirePermission(P.shiftUse, MODULE)
  @ApiOperation({
    summary: 'Your open shift with what the system expects so far, per payment mode',
  })
  current(@Req() req: HttpReq) {
    return this.shifts.current(actorOf(req));
  }

  @Get('shifts')
  @NotSensitive()
  @RequireAnyPermission(USE_OR_REVIEW)
  @ApiOperation({ summary: 'Shifts: your own, or every shift with pharmacy.shift.review' })
  async list(
    @Req() req: HttpReq,
    @Query('status') status?: string,
    @Query('userId') userId?: string,
    @Query('page') page?: string,
  ) {
    return this.shifts.list(actorOf(req), await this.review(req), {
      status: textOf(status),
      userId: textOf(userId),
      page: numberOf(page) ?? 1,
    });
  }

  @Get('shifts/:id')
  @NotSensitive()
  @RequireAnyPermission(USE_OR_REVIEW)
  @ApiOperation({ summary: 'One shift with expected, counted and the difference per mode' })
  async one(@Req() req: HttpReq, @Param('id') id: string) {
    return this.shifts.get(actorOf(req), idOf(id), await this.review(req));
  }

  @Post('shifts/:id/close')
  @HttpCode(200)
  @RequireAnyPermission(USE_OR_REVIEW)
  @ApiOperation({
    summary: 'Close a shift with the counted money per mode; a difference needs a reason',
  })
  async close(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.shifts.close(actorOf(req), idOf(id), body, await this.review(req));
  }
}
