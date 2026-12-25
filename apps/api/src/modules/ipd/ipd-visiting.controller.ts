import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { AuditRead } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, idOf, type HttpReq } from './ipd-actor';
import { IpdVisitingService } from './ipd-visiting.service';
import { IPD_MODULE, IPD_PERMISSIONS as P } from './ipd.config';

const SETUP = [P.setupWrite, { module: IPD_MODULE }] as const;

/** Outside doctors: the hospital's list and their logins. The service narrows who may change what. */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd/visiting-doctors')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdVisitingController {
  constructor(private readonly visiting: IpdVisitingService) {}

  @Get()
  @AuditRead('IPD_VISITING_DOCTORS_VIEW', 'IPD_ADMISSION')
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Outside doctors, their logins, and who may change them' })
  list(@Req() req: HttpReq) {
    return this.visiting.list(actorOf(req));
  }

  @Post(':id/active')
  @HttpCode(200)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Switch an outside doctor off or on (set-up right in every branch)' })
  setActive(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.visiting.setActive(actorOf(req), idOf(id), body);
  }

  @Post(':id/login')
  @HttpCode(200)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Super Admin: link a login to an outside doctor' })
  link(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.visiting.link(actorOf(req), idOf(id), body);
  }

  @Post(':id/login/end')
  @HttpCode(200)
  @RequirePermission(...SETUP)
  @ApiOperation({ summary: 'Super Admin: end the login link, with a reason' })
  unlink(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.visiting.unlink(actorOf(req), idOf(id), body);
  }
}
