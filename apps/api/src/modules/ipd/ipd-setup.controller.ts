import { Body, Controller, Get, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, idOf, type HttpReq } from './ipd-actor';
import { IpdBoardService } from './ipd-board.service';
import { IpdSetupService } from './ipd-setup.service';
import { IPD_MODULE, IPD_PERMISSIONS as P } from './ipd.config';

const SETUP = [P.setupWrite, { module: IPD_MODULE }] as const;

/** IPD setup (ipd.setup.write) and the bed board (ipd.board.read), always of the active branch. */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdSetupController {
  constructor(
    private readonly setup: IpdSetupService,
    private readonly boardService: IpdBoardService,
  ) {}

  @Get('bed-board')
  @AuditRead('IPD_BED_BOARD_VIEW', 'IPD_ADMISSION')
  @RequirePermission(P.boardRead, { module: IPD_MODULE })
  @ApiOperation({ summary: 'Wards and rooms of the active branch with their beds' })
  board(@Req() req: HttpReq) {
    return this.boardService.board(actorOf(req));
  }

  @Get('setup')
  @NotSensitive()
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Room categories with rates, wards with beds and the amounts' })
  view(@Req() req: HttpReq) {
    return this.setup.view(actorOf(req));
  }

  @Post('categories')
  @HttpCode(201)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Add a room category with its rate per day (paise)' })
  createCategory(@Req() req: HttpReq, @Body() body: unknown) {
    return this.setup.createCategory(actorOf(req), body);
  }

  @Put('categories/:id')
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Rename a room category, or switch it on or off' })
  updateCategory(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.setup.updateCategory(actorOf(req), idOf(id), body);
  }

  @Post('categories/:id/rates')
  @HttpCode(201)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'A new rate from today or a later date; old rates are never changed' })
  addRate(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.setup.addRate(actorOf(req), idOf(id), body);
  }

  @Post('categories/:id/remove')
  @HttpCode(200)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Remove a category that has no ward and never had a patient' })
  removeCategory(@Req() req: HttpReq, @Param('id') id: string) {
    return this.setup.removeCategory(actorOf(req), idOf(id));
  }

  @Post('wards')
  @HttpCode(201)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Add a ward or room with its beds' })
  createWard(@Req() req: HttpReq, @Body() body: unknown) {
    return this.setup.createWard(actorOf(req), body);
  }

  @Post('wards/bulk')
  @HttpCode(201)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Add many rooms at once (prefix and numbers); all or none' })
  createWards(@Req() req: HttpReq, @Body() body: unknown) {
    return this.setup.createWards(actorOf(req), body);
  }

  @Put('wards/:id')
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Change the name, category, who can be placed, or switch on or off' })
  updateWard(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.setup.updateWard(actorOf(req), idOf(id), body);
  }

  @Post('wards/:id/remove')
  @HttpCode(200)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Remove a ward that never had a patient' })
  removeWard(@Req() req: HttpReq, @Param('id') id: string) {
    return this.setup.removeWard(actorOf(req), idOf(id));
  }

  @Post('wards/:id/beds')
  @HttpCode(201)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Add beds to a ward; the system numbers them' })
  addBeds(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.setup.addBeds(actorOf(req), idOf(id), body);
  }

  @Put('beds/:id')
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Switch a bed on or off' })
  updateBed(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.setup.updateBed(actorOf(req), idOf(id), body);
  }

  @Post('beds/:id/remove')
  @HttpCode(200)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Remove a bed that never had a patient' })
  removeBed(@Req() req: HttpReq, @Param('id') id: string) {
    return this.setup.removeBed(actorOf(req), idOf(id));
  }

  @Put('settings')
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Nursing and duty doctor charge, suggested deposits and bill alert' })
  saveSettings(@Req() req: HttpReq, @Body() body: unknown) {
    return this.setup.saveSettings(actorOf(req), body);
  }

  @Put('settings/refund-limit')
  @RequirePermission(...SETUP)
  @ApiOperation({
    summary: 'The most an Admin may refund alone (Super Admin only; null: no limit)',
  })
  saveRefundLimit(@Req() req: HttpReq, @Body() body: unknown) {
    return this.setup.saveRefundLimit(actorOf(req), body);
  }

  @Put('settings/backdate-days')
  @RequirePermission(...SETUP)
  @ApiOperation({
    summary:
      'How many days back an admission or a move may be dated (set-up right in every branch)',
  })
  saveBackDays(@Req() req: HttpReq, @Body() body: unknown) {
    return this.setup.saveBackDays(actorOf(req), body);
  }

  @Put('visit-fees/:id')
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: "A doctor's inpatient visit fee from a date" })
  saveVisitFee(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.setup.saveVisitFee(actorOf(req), idOf(id), body);
  }
}
