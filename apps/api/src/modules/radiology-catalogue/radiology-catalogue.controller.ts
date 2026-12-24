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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import {
  RADIOLOGY_CONFIG as C,
  RADIOLOGY_MODULE_CODE as MODULE,
  RADIOLOGY_PERMISSION as P,
} from '../radiology-core/radiology.config';
import { actorOf, positiveInt, type HttpReq } from '../radiology-core/radiology-actor';
import { RadiologyConsumablesService } from './radiology-consumables.service';
import { RadiologyModalitiesService } from './radiology-modalities.service';
import { RadiologyScansService } from './radiology-scans.service';
import { NotSensitive } from '../activity/activity.decorators';

function idOf(value: string): string {
  if (!C.idPattern.test(value)) {
    throw new BadRequestException('id is not valid');
  }
  return value;
}

const text = (v: string | undefined): string | undefined => (typeof v === 'string' ? v : undefined);

/**
 * Radiology R1: the scans of the hospital (with their prices), the kinds of scan Indigo switched on, and the
 * contrast and film counts of the branch. Hospital, branch and user come ONLY from the verified token.
 */
@ApiTags('radiology')
@ApiBearerAuth()
@Controller('radiology')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class RadiologyCatalogueController {
  constructor(
    private readonly modalities: RadiologyModalitiesService,
    private readonly scans: RadiologyScansService,
    private readonly consumables: RadiologyConsumablesService,
  ) {}

  @Get('modalities')
  @NotSensitive()
  @RequirePermission(P.catalogueRead, { module: MODULE })
  @ApiOperation({
    summary: 'The kinds of scan, each with a flag: has Indigo switched it on for this hospital',
  })
  listModalities(@Req() req: HttpReq) {
    return this.modalities.list(actorOf(req));
  }

  // ------------------------------------------------------------------------------------- scans

  @Get('scans')
  @NotSensitive()
  @RequirePermission(P.catalogueRead, { module: MODULE })
  @ApiOperation({
    summary: 'The scans of the hospital with their current price (search, kind, active)',
  })
  listScans(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('modality') modality?: string,
    @Query('active') active?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.scans.list(actorOf(req), {
      q: text(q),
      modality: text(modality),
      active: text(active),
      page: positiveInt(page, 1, Number.MAX_SAFE_INTEGER),
      pageSize: positiveInt(pageSize, C.listDefaultPageSize, C.listMaxPageSize),
    });
  }

  @Get('scans/:id')
  @NotSensitive()
  @RequirePermission(P.catalogueRead, { module: MODULE })
  @ApiOperation({ summary: 'One scan' })
  oneScan(@Req() req: HttpReq, @Param('id') id: string) {
    return this.scans.one(actorOf(req), idOf(id));
  }

  @Post('scans')
  @HttpCode(201)
  @RequirePermission(P.catalogueWrite, { module: MODULE })
  @ApiOperation({
    summary: 'Add a scan (inside a kind Indigo switched on); the code never changes',
  })
  createScan(@Req() req: HttpReq, @Body() body: unknown) {
    return this.scans.create(actorOf(req), body);
  }

  @Put('scans/:id')
  @HttpCode(200)
  @RequirePermission(P.catalogueWrite, { module: MODULE })
  @ApiOperation({
    summary: 'Change a scan, its price (a new version in the price history) or switch it off or on',
  })
  updateScan(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.scans.update(actorOf(req), idOf(id), body);
  }

  // ------------------------------------------------------------------------------ consumables

  @Get('consumables')
  @NotSensitive()
  @RequirePermission(P.stockRead, { module: MODULE })
  @ApiOperation({
    summary: 'Contrast and film of the active branch with their counts (search, kind, low only)',
  })
  listConsumables(
    @Req() req: HttpReq,
    @Query('q') q?: string,
    @Query('kind') kind?: string,
    @Query('active') active?: string,
    @Query('low') low?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.consumables.list(actorOf(req), {
      q: text(q),
      kind: text(kind),
      active: text(active),
      lowOnly: low === 'true',
      page: positiveInt(page, 1, Number.MAX_SAFE_INTEGER),
      pageSize: positiveInt(pageSize, C.listDefaultPageSize, C.listMaxPageSize),
    });
  }

  @Post('consumables')
  @HttpCode(201)
  @RequirePermission(P.settingsWrite, { module: MODULE })
  @ApiOperation({
    summary: 'Add a contrast or film item to the active branch (an opening count may be given)',
  })
  createConsumable(@Req() req: HttpReq, @Body() body: unknown) {
    return this.consumables.create(actorOf(req), body);
  }

  @Put('consumables/:id')
  @HttpCode(200)
  @RequirePermission(P.settingsWrite, { module: MODULE })
  @ApiOperation({
    summary: 'Change a contrast or film item (name, unit, low-stock level) or switch it off or on',
  })
  updateConsumable(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.consumables.update(actorOf(req), idOf(id), body);
  }

  @Post('consumables/:id/adjust')
  @HttpCode(200)
  @RequirePermission(P.stockAdjust, { module: MODULE })
  @ApiOperation({ summary: 'Correct a count by a signed amount; a written reason is required' })
  adjustConsumable(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.consumables.adjust(actorOf(req), idOf(id), body);
  }

  @Get('consumables/:id/moves')
  @NotSensitive()
  @RequirePermission(P.stockRead, { module: MODULE })
  @ApiOperation({ summary: 'Every change of one count, newest first' })
  consumableMoves(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.consumables.moves(
      actorOf(req),
      idOf(id),
      positiveInt(page, 1, Number.MAX_SAFE_INTEGER),
      positiveInt(pageSize, C.listDefaultPageSize, C.listMaxPageSize),
    );
  }
}
