import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { NotSensitive } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, idOf, type HttpReq } from './ipd-actor';
import { IpdProceduresService } from './ipd-procedures.service';
import { IPD_MODULE, IPD_PERMISSIONS as P } from './ipd.config';

const SETUP = [P.setupWrite, { module: IPD_MODULE }] as const;

/**
 * Inpatient procedure items, managed in IPD set-up. Items and prices are shared by all branches, so every change
 * also needs the set-up right in every branch (checked by the service).
 */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd/procedure-items')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdProceduresController {
  constructor(private readonly procedures: IpdProceduresService) {}

  @Get()
  @NotSensitive()
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'The procedure items with their price now and the next one' })
  list(@Req() req: HttpReq) {
    return this.procedures.list(actorOf(req));
  }

  @Get('movable')
  @NotSensitive()
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Lab tests that can be moved, with the OPD orders waiting for each' })
  movable(@Req() req: HttpReq, @Query('q') q?: string) {
    return this.procedures.movable(actorOf(req), typeof q === 'string' ? q : '');
  }

  @Get(':id/prices')
  @NotSensitive()
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'All prices of one procedure, newest first' })
  history(@Req() req: HttpReq, @Param('id') id: string) {
    return this.procedures.history(actorOf(req), idOf(id));
  }

  @Post()
  @HttpCode(201)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Add a procedure with its code, name, price (paise) and start date' })
  create(@Req() req: HttpReq, @Body() body: unknown) {
    return this.procedures.create(actorOf(req), body);
  }

  @Put(':id')
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Rename a procedure (only while never used), or switch it on or off' })
  update(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.procedures.update(actorOf(req), idOf(id), body);
  }

  @Post(':id/prices')
  @HttpCode(200)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'A new price from today or a later date; old prices are never changed' })
  addPrice(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.procedures.addPrice(actorOf(req), idOf(id), body);
  }

  @Post(':id/move')
  @HttpCode(200)
  @RequirePermission(...SETUP)
  @ApiOperation({
    summary: 'Move a lab test to procedures, keeping code and prices. Cannot be undone',
  })
  move(@Req() req: HttpReq, @Param('id') id: string) {
    return this.procedures.move(actorOf(req), idOf(id));
  }
}
