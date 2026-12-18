import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { PharmacyRateLimitGuard } from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { PHARMACY_PERMISSION as P } from '../pharmacy-stock/pharmacy-stock.config';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';
import {
  MODULE,
  actorOf,
  idOf,
  keyOf,
  numberOf,
  textOf,
  type HttpReq,
} from './pharmacy-billing.http';
import { PharmacyReturnsService } from './pharmacy-returns.service';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';

const READ = [
  { code: P.returnsCreate, module: MODULE.module },
  { code: P.salesRead, module: MODULE.module },
];

/** Pharmacy Part 14: returns and credit notes. Making one needs pharmacy.returns.create (and pharmacy.returns.approve when the setting asks for an approver). */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyReturnsController {
  constructor(private readonly returns: PharmacyReturnsService) {}

  @Post('sales/:id/returns')
  @HttpCode(201)
  @RequirePermission(P.returnsCreate, MODULE)
  @ApiOperation({
    summary:
      'Return items of a bill: credit note, stock back to the same batch, refund by mode (Idempotency-Key)',
  })
  create(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers(C.keyHeader) key?: string,
  ) {
    return this.returns.create(actorOf(req), idOf(id), body, keyOf(key));
  }

  @Get('sales/:id/returns')
  @NotSensitive()
  @RequireAnyPermission(READ)
  @ApiOperation({ summary: 'The returns of one bill' })
  ofSale(@Req() req: HttpReq, @Param('id') id: string) {
    return this.returns.ofSale(actorOf(req), idOf(id));
  }

  @Get('returns')
  @NotSensitive()
  @RequirePermission(P.salesRead, MODULE)
  @ApiOperation({ summary: 'The credit notes of this branch' })
  list(@Req() req: HttpReq, @Query('q') q?: string, @Query('page') page?: string) {
    return this.returns.list(actorOf(req), { q: textOf(q), page: numberOf(page) ?? 1 });
  }

  @Get('returns/:id')
  @AuditRead('PHARMACY_RETURN_VIEW', 'PHARMACY_RETURN')
  @RequireAnyPermission(READ)
  @ApiOperation({
    summary: 'One return (a person without pharmacy.sales.read sees only their own)',
  })
  one(@Req() req: HttpReq, @Param('id') id: string) {
    return this.returns.get(actorOf(req), idOf(id));
  }

  @Get('returns/:id/print-data')
  @AuditRead('PHARMACY_RETURN_PRINT', 'PHARMACY_RETURN', 'PRINT')
  @RequireAnyPermission(READ)
  @ApiOperation({ summary: 'The credit note as a printable document' })
  print(@Req() req: HttpReq, @Param('id') id: string) {
    return this.returns.printData(actorOf(req), idOf(id));
  }
}
