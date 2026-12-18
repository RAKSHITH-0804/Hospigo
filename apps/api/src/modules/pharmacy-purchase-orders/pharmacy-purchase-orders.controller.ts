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
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import type { AccessClaims, HospitalAccessClaims } from '../auth/token.types';
import { isHospitalTokenType } from '../auth/token.types';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { PHARMACY_MODULE_CODE } from '../pharmacy-stock/pharmacy-stock.config';
import {
  PHARMACY_PO_CONFIG as C,
  PHARMACY_PO_PERMISSIONS as P,
} from './pharmacy-purchase-orders.config';
import { PharmacyPurchaseOrdersService } from './pharmacy-purchase-orders.service';
import { PharmacyRateLimitGuard } from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { NotSensitive } from '../activity/activity.decorators';

type HttpReq = { auth?: AccessClaims };
const MODULE = { module: PHARMACY_MODULE_CODE } as const;

/** Hospital, branch and user come ONLY from the verified token, never from the request. */
export function poActorOf(req: HttpReq): PharmacyActor {
  if (!req.auth || !isHospitalTokenType(req.auth.tokenType)) {
    throw new UnauthorizedException('Hospital token required');
  }
  const claims = req.auth as HospitalAccessClaims;
  return { tenantId: claims.tenantId, userId: claims.userId, branchId: claims.branchId };
}

export function poIdOf(value: string): string {
  if (!C.idPattern.test(value)) throw new BadRequestException('id is not valid');
  return value;
}
export const poNumberOf = (raw: string | undefined): number | undefined => {
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 1 ? n : undefined;
};
export const poText = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const keyOf = (h: string | string[] | undefined): string | null =>
  typeof h === 'string' && h.trim() !== '' ? h.trim() : null;

/**
 * Pharmacy P1b: purchase orders. Reading, creating, changing a draft, sending, cancelling, closing and receiving
 * against an order need pharmacy.stock.receive; approving or sending back needs pharmacy.settings.write. An order
 * belongs to the branch that made it. Receiving takes an Idempotency-Key header (or the body field idempotencyKey).
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy/purchase-orders')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyPurchaseOrdersController {
  constructor(private readonly orders: PharmacyPurchaseOrdersService) {}

  @Get()
  @NotSensitive()
  @RequirePermission(P.manage, MODULE)
  @ApiOperation({
    summary: 'The purchase orders of this branch (filter by status or supplier, search the number)',
  })
  list(
    @Req() req: HttpReq,
    @Query('status') status?: string,
    @Query('supplierId') supplierId?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
  ) {
    return this.orders.list(poActorOf(req), {
      status: poText(status),
      supplierId: poText(supplierId),
      q: poText(q),
      page: poNumberOf(page),
    });
  }

  @Post()
  @HttpCode(201)
  @RequirePermission(P.manage, MODULE)
  @ApiOperation({ summary: 'Create a purchase order (a draft with its number)' })
  create(@Req() req: HttpReq, @Body() body: unknown, @Headers(C.keyHeader) key?: string) {
    return this.orders.create(poActorOf(req), body, keyOf(key));
  }

  @Get(':id')
  @NotSensitive()
  @RequirePermission(P.manage, MODULE)
  @ApiOperation({
    summary: 'One purchase order with its lines, what was received and the receipts',
  })
  one(@Req() req: HttpReq, @Param('id') id: string) {
    return this.orders.get(poActorOf(req), poIdOf(id));
  }

  @Put(':id')
  @HttpCode(200)
  @RequirePermission(P.manage, MODULE)
  @ApiOperation({ summary: 'Change a draft order (supplier, note, date, lines)' })
  update(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.orders.update(poActorOf(req), poIdOf(id), body);
  }

  @Post(':id/send')
  @HttpCode(200)
  @RequirePermission(P.manage, MODULE)
  @ApiOperation({
    summary: 'Send the order (to approval first when the hospital setting asks for it)',
  })
  send(@Req() req: HttpReq, @Param('id') id: string) {
    return this.orders.send(poActorOf(req), poIdOf(id));
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission(P.approve, MODULE)
  @ApiOperation({ summary: 'Approve an order that waits for approval (it becomes Sent)' })
  approve(@Req() req: HttpReq, @Param('id') id: string) {
    return this.orders.approve(poActorOf(req), poIdOf(id));
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermission(P.approve, MODULE)
  @ApiOperation({ summary: 'Send an order that waits for approval back to a draft' })
  reject(@Req() req: HttpReq, @Param('id') id: string) {
    return this.orders.reject(poActorOf(req), poIdOf(id));
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission(P.manage, MODULE)
  @ApiOperation({ summary: 'Cancel an order (not once goods were received against it)' })
  cancel(@Req() req: HttpReq, @Param('id') id: string) {
    return this.orders.cancel(poActorOf(req), poIdOf(id));
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermission(P.manage, MODULE)
  @ApiOperation({ summary: 'Close a partly delivered order (nothing more is expected)' })
  close(@Req() req: HttpReq, @Param('id') id: string) {
    return this.orders.close(poActorOf(req), poIdOf(id));
  }

  @Post(':id/receive')
  @HttpCode(201)
  @RequirePermission(P.manage, MODULE)
  @ApiOperation({
    summary:
      'Receive goods against the order (partial deliveries allowed, never more than ordered)',
  })
  receive(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers(C.keyHeader) key?: string,
  ) {
    return this.orders.receive(poActorOf(req), poIdOf(id), body, keyOf(key));
  }
}

/** The supplier price history of a medicine, from the goods receipts. Needs the buying side's permission. */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy/medicines')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacySupplierPricesController {
  constructor(private readonly orders: PharmacyPurchaseOrdersService) {}

  @Get(':id/supplier-prices')
  @NotSensitive()
  @RequirePermission(P.manage, MODULE)
  @ApiOperation({
    summary: 'What each supplier charged for this medicine, newest first (from the goods receipts)',
  })
  prices(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Query('supplierId') supplierId?: string,
    @Query('page') page?: string,
  ) {
    return this.orders.priceHistory(poActorOf(req), poIdOf(id), {
      supplierId: poText(supplierId),
      page: poNumberOf(page),
    });
  }
}
