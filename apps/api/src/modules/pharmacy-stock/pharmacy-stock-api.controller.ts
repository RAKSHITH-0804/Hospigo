import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import type { AccessClaims, HospitalAccessClaims } from '../auth/token.types';
import { isHospitalTokenType } from '../auth/token.types';
import type { PharmacyActor } from './pharmacy-medicines.service';
import {
  PHARMACY_STOCK_API_CONFIG as C,
  PHARMACY_STOCK_PERMISSIONS as P,
} from './pharmacy-stock-api.config';
import { PharmacyStockApiService } from './pharmacy-stock-api.service';
import { PHARMACY_MODULE_CODE } from './pharmacy-stock.config';
import { PharmacyRateLimitGuard } from './pharmacy-rate-limit.guard';
import { NotSensitive } from '../activity/activity.decorators';

type HttpReq = { auth?: AccessClaims };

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

function numberOf(raw: string | undefined): number | undefined {
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 1 ? n : undefined;
}

const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const keyOf = (h: string | string[] | undefined): string | null =>
  typeof h === 'string' && h.trim() !== '' ? h.trim() : null;

const MODULE = { module: PHARMACY_MODULE_CODE } as const;

/**
 * Pharmacy P1-4a: stock. Reading needs pharmacy.stock.read, receiving goods pharmacy.stock.receive, correcting a
 * batch pharmacy.stock.adjust, the setting pharmacy.settings.write; the module switch must be on for the branch.
 * Writes take an Idempotency-Key header (or the body field idempotencyKey): the same key twice does nothing twice.
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy/stock')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyStockApiController {
  constructor(private readonly stock: PharmacyStockApiService) {}

  @Get('settings')
  @NotSensitive()
  @RequirePermission(P.read, MODULE)
  @ApiOperation({ summary: 'The Pharmacy settings (days for "expiring soon")' })
  settings(@Req() req: HttpReq) {
    return this.stock.getSettings(actorOf(req));
  }

  @Put('settings')
  @HttpCode(200)
  @RequirePermission(P.settings, MODULE)
  @ApiOperation({ summary: 'Change the days for "expiring soon" (1 to 730)' })
  putSettings(@Req() req: HttpReq, @Body() body: unknown) {
    return this.stock.putSettings(actorOf(req), body);
  }

  @Get('overview')
  @NotSensitive()
  @RequirePermission(P.read, MODULE)
  @ApiOperation({
    summary: 'One row per medicine for this branch: sellable, expired and expiring-soon units',
  })
  overview(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('filter') filter?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.stock.overview(actorOf(req), {
      q: text(q),
      filter: text(filter),
      page: numberOf(page),
      pageSize: numberOf(pageSize),
    });
  }

  @Get('availability')
  @NotSensitive()
  @RequireAnyPermission([
    { code: P.check, module: PHARMACY_MODULE_CODE },
    { code: P.read, module: PHARMACY_MODULE_CODE },
  ])
  @ApiOperation({
    summary:
      'The quantity of each asked medicine that can be sold in THIS branch today (expired stock not counted): the doctor stock check',
  })
  availability(@Req() req: HttpReq, @Query('medicineIds') medicineIds?: string) {
    return this.stock.availability(actorOf(req), text(medicineIds));
  }

  @Get('batches')
  @NotSensitive()
  @RequirePermission(P.read, MODULE)
  @ApiOperation({
    summary: 'The batches of this branch (filter available, expiring, expired, empty)',
  })
  batches(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('medicineId') medicineId?: string,
    @Query('filter') filter?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.stock.batches(actorOf(req), {
      q: text(q),
      medicineId: text(medicineId),
      filter: text(filter),
      page: numberOf(page),
      pageSize: numberOf(pageSize),
    });
  }

  @Get('batches/:id')
  @NotSensitive()
  @RequirePermission(P.read, MODULE)
  @ApiOperation({ summary: 'One batch with its movement history (newest first)' })
  batch(@Req() req: HttpReq, @Param('id') id: string) {
    return this.stock.batch(actorOf(req), idOf(id));
  }

  @Post('batches/:id/adjust')
  @HttpCode(200)
  @RequirePermission(P.adjust, MODULE)
  @ApiOperation({ summary: 'Correct one batch, plus or minus, with a written reason' })
  adjust(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers(C.keyHeader) key?: string,
  ) {
    return this.stock.adjust(actorOf(req), idOf(id), body, keyOf(key));
  }

  @Post('receipts/preview')
  @HttpCode(200)
  @RequirePermission(P.receive, MODULE)
  @ApiOperation({
    summary: 'The arithmetic of a goods receipt as the form shows it (nothing is saved)',
  })
  preview(@Req() req: HttpReq, @Body() body: unknown) {
    return this.stock.preview(actorOf(req), body);
  }

  @Post('receipts')
  @HttpCode(201)
  @RequirePermission(P.receive, MODULE)
  @ApiOperation({ summary: 'Receive goods from a supplier: one receipt, its lines, the stock' })
  receive(@Req() req: HttpReq, @Body() body: unknown, @Headers(C.keyHeader) key?: string) {
    return this.stock.receive(actorOf(req), body, keyOf(key));
  }

  @Get('receipts')
  @NotSensitive()
  @RequirePermission(P.receive, MODULE)
  @ApiOperation({ summary: 'The goods receipts of this branch (search by invoice number)' })
  receipts(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('supplierId') supplierId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.stock.receipts(actorOf(req), {
      q: text(q),
      supplierId: text(supplierId),
      page: numberOf(page),
      pageSize: numberOf(pageSize),
    });
  }

  @Get('receipts/:id')
  @NotSensitive()
  @RequirePermission(P.receive, MODULE)
  @ApiOperation({ summary: 'One goods receipt with its lines' })
  receipt(@Req() req: HttpReq, @Param('id') id: string) {
    return this.stock.receipt(actorOf(req), idOf(id));
  }
}
