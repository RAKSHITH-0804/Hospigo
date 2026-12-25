import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { AuditRead } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, idOf, type HttpReq } from './ipd-actor';
import { IpdCancelRequestsService } from './ipd-cancel-requests.service';
import { IPD_MODULE, IPD_PERMISSIONS as P } from './ipd.config';

const ASK = [P.admissionsCreate, { module: IPD_MODULE }] as const;
// whoever may cancel in one step
const DECIDE = [P.setupWrite, { module: IPD_MODULE }] as const;

/**
 * Requests to cancel an admission. The paths say "cancellation": the activity log files a route with the word
 * "cancel" as a removal, and asking removes nothing.
 */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdCancelRequestsController {
  constructor(private readonly requests: IpdCancelRequestsService) {}

  @Post('admissions/:id/cancellation-requests')
  @HttpCode(201)
  @RequirePermission(...ASK)
  @ApiOperation({ summary: 'Ask to cancel an admission made in error, with a reason' })
  ask(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.requests.ask(actorOf(req), idOf(id), body);
  }

  @Get('cancellation-requests')
  @AuditRead('IPD_CANCELLATION_REQUESTS_VIEW', 'IPD_ADMISSION')
  @RequirePermission(...DECIDE)
  @ApiOperation({ summary: 'Cancellations that wait, and those decided in the last 7 days' })
  list(@Req() req: HttpReq) {
    return this.requests.list(actorOf(req));
  }

  @Post('cancellation-requests/:id/approve')
  @HttpCode(200)
  @RequirePermission(...DECIDE)
  @ApiOperation({
    summary: 'Approve: the admission is cancelled, with the same checks as in one step',
  })
  approve(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.requests.approve(actorOf(req), idOf(id), body);
  }

  @Post('cancellation-requests/:id/reject')
  @HttpCode(200)
  @RequirePermission(...DECIDE)
  @ApiOperation({ summary: 'Decline, with a note' })
  reject(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.requests.reject(actorOf(req), idOf(id), body);
  }
}
