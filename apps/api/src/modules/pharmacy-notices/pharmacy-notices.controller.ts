import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import type { AccessClaims, HospitalAccessClaims } from '../auth/token.types';
import { isHospitalTokenType } from '../auth/token.types';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { PHARMACY_MODULE_CODE, PHARMACY_PERMISSION } from '../pharmacy-stock/pharmacy-stock.config';
import { PharmacyNoticesService } from './pharmacy-notices.service';
import { PharmacyRateLimitGuard } from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { NotSensitive } from '../activity/activity.decorators';

type HttpReq = { auth?: AccessClaims };
const MODULE = { module: PHARMACY_MODULE_CODE } as const;
/** The people who may adjust stock in a branch are the ones who see its notices. */
const NOTICE_PERMISSION = PHARMACY_PERMISSION.stockAdjust;

function actorOf(req: HttpReq): PharmacyActor {
  if (!req.auth || !isHospitalTokenType(req.auth.tokenType)) {
    throw new UnauthorizedException('Hospital token required');
  }
  const claims = req.auth as HospitalAccessClaims;
  return { tenantId: claims.tenantId, userId: claims.userId, branchId: claims.branchId };
}

/** Pharmacy notices of the branch (transfer differences, and later stock changes). Hospital, branch and user come from the token. */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy/notices')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyNoticesController {
  constructor(private readonly notices: PharmacyNoticesService) {}

  @Get()
  @NotSensitive()
  @RequirePermission(NOTICE_PERMISSION, MODULE)
  @ApiOperation({ summary: 'The notices of this branch (unread first)' })
  list(@Req() req: HttpReq, @Query('unread') unread?: string, @Query('page') page?: string) {
    const n = Number(page);
    return this.notices.list(actorOf(req), {
      unread: unread === 'true',
      page: Number.isInteger(n) && n >= 1 ? n : undefined,
    });
  }

  @Post(':id/read')
  @HttpCode(200)
  @RequirePermission(NOTICE_PERMISSION, MODULE)
  @ApiOperation({ summary: 'Mark a notice read' })
  read(@Req() req: HttpReq, @Param('id') id: string) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new BadRequestException('id is not valid');
    return this.notices.markRead(actorOf(req), id);
  }
}
