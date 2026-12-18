import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import type { AccessClaims, HospitalAccessClaims } from '../auth/token.types';
import { isHospitalTokenType } from '../auth/token.types';
import { PHARMACY_MEDICINES_CONFIG as C } from './pharmacy-medicines.config';
import { PharmacyMedicinesService, type PharmacyActor } from './pharmacy-medicines.service';
import { PHARMACY_MODULE_CODE, PHARMACY_PERMISSION } from './pharmacy-stock.config';
import { PharmacyRateLimitGuard, PharmacyRateClass } from './pharmacy-rate-limit.guard';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';

type HttpReq = { auth?: AccessClaims };
type HttpRes = { setHeader: (name: string, value: string) => unknown };

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Hospital, branch and user come ONLY from the verified token, never from the request. */
function actorOf(req: HttpReq): PharmacyActor {
  if (!req.auth || !isHospitalTokenType(req.auth.tokenType)) {
    throw new UnauthorizedException('Hospital token required');
  }
  const claims = req.auth as HospitalAccessClaims;
  return { tenantId: claims.tenantId, userId: claims.userId, branchId: claims.branchId };
}

function idOf(value: string): string {
  if (!C.idPattern.test(value)) {
    throw new BadRequestException('id is not valid');
  }
  return value;
}

function positiveInt(raw: string | undefined, fallback: number, max: number): number {
  const n = Number(raw);
  return !raw || !Number.isInteger(n) || n < 1 ? fallback : Math.min(n, max);
}

/**
 * Pharmacy P1-1: the medicine master. Reading needs pharmacy.masters.read, changing needs
 * pharmacy.masters.write; the module switch must be on for the branch.
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy/medicines')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class PharmacyMedicinesController {
  constructor(private readonly medicines: PharmacyMedicinesService) {}

  @Get()
  @NotSensitive()
  @RequirePermission(PHARMACY_PERMISSION.mastersRead, { module: PHARMACY_MODULE_CODE })
  @ApiOperation({
    summary:
      'The medicines of the hospital (search by name or code; filter active, schedule, enabled in a branch), with the allowed units and schedules',
  })
  async list(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('active') active?: string,
    @Query('schedule') schedule?: string,
    @Query('branchId') branchId?: string,
    @Query('branchEnabled') branchEnabled?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.medicines.list(actorOf(req), {
      q: typeof q === 'string' ? q : undefined,
      active: typeof active === 'string' ? active : undefined,
      schedule: typeof schedule === 'string' ? schedule : undefined,
      branchId: typeof branchId === 'string' ? branchId : undefined,
      branchEnabled: typeof branchEnabled === 'string' ? branchEnabled : undefined,
      page: positiveInt(page, 1, Number.MAX_SAFE_INTEGER),
      pageSize: positiveInt(pageSize, C.listDefaultPageSize, C.listMaxPageSize),
    });
  }

  @Get('export')
  @AuditRead('PHARMACY_MEDICINES_EXPORT', 'PHARMACY_MEDICINE', 'EXPORT')
  @PharmacyRateClass('export')
  @RequirePermission(PHARMACY_PERMISSION.mastersRead, { module: PHARMACY_MODULE_CODE })
  @ApiOperation({
    summary: 'The whole medicine list as an Excel file (same columns as the upload)',
  })
  async export(@Req() req: HttpReq, @Res({ passthrough: true }) res: HttpRes) {
    const bytes = await this.medicines.exportXlsx(actorOf(req));
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', 'attachment; filename="medicines.xlsx"');
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(bytes);
  }

  @Get(':id')
  @NotSensitive()
  @RequirePermission(PHARMACY_PERMISSION.mastersRead, { module: PHARMACY_MODULE_CODE })
  @ApiOperation({ summary: 'One medicine' })
  async one(@Req() req: HttpReq, @Param('id') id: string) {
    return this.medicines.one(actorOf(req), idOf(id));
  }

  @Post()
  @HttpCode(201)
  @RequirePermission(PHARMACY_PERMISSION.mastersWrite, { module: PHARMACY_MODULE_CODE })
  @ApiOperation({ summary: 'Add a medicine (the code is chosen now and never changes)' })
  async create(@Req() req: HttpReq, @Body() body: unknown) {
    return this.medicines.create(actorOf(req), body);
  }

  @Put(':id')
  @HttpCode(200)
  @RequirePermission(PHARMACY_PERMISSION.mastersWrite, { module: PHARMACY_MODULE_CODE })
  @ApiOperation({
    summary: 'Change a medicine or switch it off or on (never deleted; the code cannot change)',
  })
  async update(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.medicines.update(actorOf(req), idOf(id), body);
  }

  @Put(':id/branches/:branchId')
  @HttpCode(200)
  @RequirePermission(PHARMACY_PERMISSION.mastersWrite, { module: PHARMACY_MODULE_CODE })
  @ApiOperation({ summary: 'Switch a medicine on or off for one branch (no row = on everywhere)' })
  async setBranch(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Param('branchId') branchId: string,
    @Body() body: unknown,
  ) {
    return this.medicines.setBranch(actorOf(req), idOf(id), idOf(branchId), body);
  }
}
