import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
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
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { PHARMACY_MODULE_CODE } from '../pharmacy-stock/pharmacy-stock.config';
import {
  PHARMACY_RX_CONFIG as C,
  PHARMACY_RX_PERMISSIONS as P,
} from './pharmacy-prescriptions.config';
import { PharmacyPrescriptionsService } from './pharmacy-prescriptions.service';
import { PharmacyRateLimitGuard } from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';

type HttpReq = { auth?: AccessClaims };
const MODULE = { module: PHARMACY_MODULE_CODE } as const;
/** Finding and opening a prescription is for the inbox and for people who may print it (they must find it first). */
const FIND = [
  { code: P.inbox, module: PHARMACY_MODULE_CODE },
  { code: P.print, module: PHARMACY_MODULE_CODE },
] as const;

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
const numberOf = (raw: string | undefined): number | undefined => {
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 1 ? n : undefined;
};
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/**
 * Pharmacy P2a: the prescription inbox and its print data. Finding and opening needs pharmacy.inbox.read or
 * pharmacy.prescriptions.print; print-data needs pharmacy.prescriptions.print. Marking a line Not taken or Bought
 * outside needs pharmacy.dispense.write or pharmacy.prescriptions.print. The view log needs
 * pharmacy.settings.write. Nothing here changes an OPD table.
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy/prescriptions')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyPrescriptionsController {
  constructor(private readonly rx: PharmacyPrescriptionsService) {}

  @Get()
  @NotSensitive()
  @RequireAnyPermission(FIND)
  @ApiOperation({
    summary: 'The prescriptions of this branch (search by name, token, phone or UHID)',
  })
  list(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('filter') filter?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.rx.list(actorOf(req), {
      q: text(q),
      filter: text(filter),
      page: numberOf(page),
      pageSize: numberOf(pageSize),
    });
  }

  @Get('open-count')
  @NotSensitive()
  @RequireAnyPermission(FIND)
  @ApiOperation({ summary: 'How many prescriptions of this branch are open (for the menu badge)' })
  openCount(@Req() req: HttpReq) {
    return this.rx.openCount(actorOf(req));
  }

  @Get('view-log')
  @AuditRead('PRESCRIPTION_VIEW_LOG_VIEW', 'PRESCRIPTION')
  @RequirePermission(P.log, MODULE)
  @ApiOperation({ summary: 'Who opened or printed which prescription, and when (this branch)' })
  viewLog(@Req() req: HttpReq, @Query('page') page?: string) {
    return this.rx.viewLog(actorOf(req), { page: numberOf(page) });
  }

  @Put('lines/:itemId/state')
  @HttpCode(200)
  @RequireAnyPermission([
    { code: P.dispense, module: PHARMACY_MODULE_CODE },
    { code: P.print, module: PHARMACY_MODULE_CODE },
  ])
  @ApiOperation({ summary: 'Mark a line Not taken, Bought outside, or back to Pending' })
  mark(@Req() req: HttpReq, @Param('itemId') itemId: string, @Body() body: unknown) {
    const state =
      body && typeof body === 'object' ? (body as { state?: unknown }).state : undefined;
    return this.rx.markLine(actorOf(req), idOf(itemId), state);
  }

  @Get(':id/print-data')
  @AuditRead('PRESCRIPTION_PRINT', 'PRESCRIPTION', 'PRINT')
  @RequirePermission(P.print, MODULE)
  @ApiOperation({
    summary:
      'What the prescription copy needs (patient, doctor as completed, medicines with their marks). Written to the view log as a print.',
  })
  printData(@Req() req: HttpReq, @Param('id') id: string) {
    return this.rx.printData(actorOf(req), idOf(id));
  }

  @Get(':id')
  @AuditRead('PRESCRIPTION_VIEW', 'PRESCRIPTION')
  @RequireAnyPermission(FIND)
  @ApiOperation({ summary: 'Open one prescription (written to the view log)' })
  one(@Req() req: HttpReq, @Param('id') id: string) {
    return this.rx.open(actorOf(req), idOf(id));
  }
}
