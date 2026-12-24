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
  PHARMACY_ACTIONS_CONFIG as C,
  PHARMACY_ACTIONS_PERMISSIONS as P,
} from './pharmacy-stock-actions.config';
import { PharmacyStockActionsService } from './pharmacy-stock-actions.service';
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
const pageOf = (raw: string | undefined): number | undefined => {
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 1 ? n : undefined;
};
const keyOf = (h: string | string[] | undefined): string | null =>
  typeof h === 'string' && h.trim() !== '' ? h.trim() : null;

/**
 * Pharmacy P4(b): write-off, disposal of expired stock, supplier returns, and the stock audit. Writing off, disposing and
 * returning need pharmacy.stock.writeoff; starting an audit, counting and reading need pharmacy.stock.adjust;
 * approving or cancelling an audit needs pharmacy.stock.audit. Writes take an Idempotency-Key header (or the body field
 * idempotencyKey). Every stock change goes through the stock engine and tells the branch's admins (a notice).
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy/stock')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyStockActionsController {
  constructor(private readonly actions: PharmacyStockActionsService) {}

  @Post('write-offs')
  @HttpCode(201)
  @RequirePermission(P.writeoff, MODULE)
  @ApiOperation({ summary: 'Write off units of one batch (a written reason is required)' })
  writeOff(@Req() req: HttpReq, @Body() body: unknown, @Headers(C.keyHeader) key?: string) {
    return this.actions.writeOff(actorOf(req), body, keyOf(key));
  }

  @Post('disposals')
  @HttpCode(201)
  @RequirePermission(P.writeoff, MODULE)
  @ApiOperation({
    summary: 'Take expired stock of one batch off the shelf (an expired batch only)',
  })
  dispose(@Req() req: HttpReq, @Body() body: unknown, @Headers(C.keyHeader) key?: string) {
    return this.actions.dispose(actorOf(req), body, keyOf(key));
  }

  @Post('supplier-returns')
  @HttpCode(201)
  @RequirePermission(P.writeoff, MODULE)
  @ApiOperation({ summary: 'Return batches to a supplier (kept apart from a write-off)' })
  createReturn(@Req() req: HttpReq, @Body() body: unknown, @Headers(C.keyHeader) key?: string) {
    return this.actions.createReturn(actorOf(req), body, keyOf(key));
  }

  @Get('supplier-returns')
  @NotSensitive()
  @RequirePermission(P.writeoff, MODULE)
  @ApiOperation({ summary: 'The supplier returns of this branch, newest first' })
  returns(@Req() req: HttpReq, @Query('page') page?: string) {
    return this.actions.listReturns(actorOf(req), pageOf(page));
  }

  @Get('supplier-returns/:id')
  @NotSensitive()
  @RequirePermission(P.writeoff, MODULE)
  @ApiOperation({ summary: 'One supplier return with its batches and reasons' })
  oneReturn(@Req() req: HttpReq, @Param('id') id: string) {
    return this.actions.getReturn(actorOf(req), idOf(id));
  }

  @Post('audits')
  @HttpCode(201)
  @RequirePermission(P.count, MODULE)
  @ApiOperation({
    summary:
      'Start a stock audit: a count sheet of the batches with stock (one open audit per branch)',
  })
  startAudit(@Req() req: HttpReq, @Body() body: unknown) {
    return this.actions.startAudit(actorOf(req), body);
  }

  @Get('audits')
  @NotSensitive()
  @RequirePermission(P.count, MODULE)
  @ApiOperation({ summary: 'The stock audits of this branch, newest first' })
  audits(@Req() req: HttpReq, @Query('page') page?: string) {
    return this.actions.listAudits(actorOf(req), pageOf(page));
  }

  @Get('audits/:id')
  @NotSensitive()
  @RequirePermission(P.count, MODULE)
  @ApiOperation({ summary: 'One audit with its count sheet and the differences' })
  oneAudit(@Req() req: HttpReq, @Param('id') id: string) {
    return this.actions.getAudit(actorOf(req), idOf(id));
  }

  @Put('audits/:id/counts')
  @HttpCode(200)
  @RequirePermission(P.count, MODULE)
  @ApiOperation({ summary: 'Enter the counted quantities (while the audit is open)' })
  counts(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.actions.saveCounts(actorOf(req), idOf(id), body);
  }

  @Post('audits/:id/approve')
  @HttpCode(200)
  @RequirePermission(P.audit, MODULE)
  @ApiOperation({ summary: 'Approve the audit: the differences are posted as adjustments' })
  approve(@Req() req: HttpReq, @Param('id') id: string) {
    return this.actions.approveAudit(actorOf(req), idOf(id));
  }

  @Post('audits/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.audit, MODULE)
  @ApiOperation({ summary: 'Cancel an open audit (nothing is posted)' })
  cancel(@Req() req: HttpReq, @Param('id') id: string) {
    return this.actions.cancelAudit(actorOf(req), idOf(id));
  }
}
