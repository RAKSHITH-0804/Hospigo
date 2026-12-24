import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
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
import { PHARMACY_MODULE_CODE } from '../pharmacy-stock/pharmacy-stock.config';
import {
  PHARMACY_TRANSFERS_CONFIG as C,
  PHARMACY_TRANSFER_PERMISSION as PERMISSION,
} from './pharmacy-transfers.config';
import { PharmacyTransfersService } from './pharmacy-transfers.service';
import { PharmacyRateLimitGuard } from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { NotSensitive } from '../activity/activity.decorators';

type HttpReq = { auth?: AccessClaims };
const MODULE = { module: PHARMACY_MODULE_CODE } as const;

/** Hospital, branch and user come ONLY from the verified token, never from the request. */
function actorOf(req: HttpReq): PharmacyActor {
  if (!req.auth || !isHospitalTokenType(req.auth.tokenType)) {
    throw new UnauthorizedException('Hospital token required');
  }
  const claims = req.auth as HospitalAccessClaims;
  return { tenantId: claims.tenantId, userId: claims.userId, branchId: claims.branchId };
}

function idOf(value: string): string {
  if (!C.idPattern.test(value)) throw new BadRequestException('id is not valid');
  return value;
}
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const keyOf = (h: string | string[] | undefined): string | null =>
  typeof h === 'string' && h.trim() !== '' ? h.trim() : null;

/**
 * Pharmacy P1c(a): stock transfer between branches. Sending and confirming (and reading) need pharmacy.stock.adjust,
 * with the Pharmacy module on for the branch. The sender is charged at once; the receiving branch confirms what arrived.
 * Sending takes an Idempotency-Key header (or the body field idempotencyKey): the same key twice does nothing twice.
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy/transfers')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyTransfersController {
  constructor(private readonly transfers: PharmacyTransfersService) {}

  @Get('branches')
  @NotSensitive()
  @RequirePermission(PERMISSION, MODULE)
  @ApiOperation({ summary: 'The other branches that can receive a transfer' })
  branches(@Req() req: HttpReq) {
    return this.transfers.destinations(actorOf(req));
  }

  @Get()
  @NotSensitive()
  @RequirePermission(PERMISSION, MODULE)
  @ApiOperation({
    summary: 'The transfers this branch sent (out), is to receive (in), or both (all)',
  })
  list(
    @Req() req: HttpReq,
    @Query('box') box?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
  ) {
    const n = Number(page);
    return this.transfers.list(actorOf(req), {
      box: text(box),
      status: text(status),
      page: Number.isInteger(n) && n >= 1 ? n : undefined,
    });
  }

  @Post()
  @HttpCode(201)
  @RequirePermission(PERMISSION, MODULE)
  @ApiOperation({
    summary: 'Send stock to another branch (charged now, In Transit until confirmed)',
  })
  send(@Req() req: HttpReq, @Body() body: unknown, @Headers(C.keyHeader) key?: string) {
    return this.transfers.send(actorOf(req), body, keyOf(key));
  }

  @Get(':id')
  @NotSensitive()
  @RequirePermission(PERMISSION, MODULE)
  @ApiOperation({ summary: 'One transfer with its batches (only for the two branches)' })
  one(@Req() req: HttpReq, @Param('id') id: string) {
    return this.transfers.get(actorOf(req), idOf(id));
  }

  @Post(':id/receive')
  @HttpCode(200)
  @RequirePermission(PERMISSION, MODULE)
  @ApiOperation({ summary: 'The receiving branch confirms what arrived, line by line' })
  receive(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.transfers.receive(actorOf(req), idOf(id), body);
  }
}
