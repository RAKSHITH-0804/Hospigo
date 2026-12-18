import { Controller, Get, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequireAnyPermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, type HttpReq } from './radiology-actor';
import { RadiologyHomeService } from './radiology-home.service';
import { RADIOLOGY_HOME_PERMISSIONS, RADIOLOGY_MODULE_CODE } from './radiology.config';
import { NotSensitive } from '../activity/activity.decorators';

const ANY_RADIOLOGY = RADIOLOGY_HOME_PERMISSIONS.map((code) => ({
  code,
  module: RADIOLOGY_MODULE_CODE,
}));

/**
 * Radiology R0: the API exists and is guarded (module switch + permission). The health route proves the guards;
 * the home route is the dashboard (one call, each block sent only to the people who may see it).
 */
@ApiTags('radiology')
@ApiBearerAuth()
@Controller('radiology')
@TokenKinds('HOSPITAL')
export class RadiologyCoreController {
  constructor(private readonly home: RadiologyHomeService) {}

  @Get('health')
  @NotSensitive()
  @RequireAnyPermission(ANY_RADIOLOGY)
  @ApiOperation({ summary: 'Radiology is on for this branch and the caller may use it' })
  @ApiOkResponse({ schema: { example: { status: 'ok' } } })
  health(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('home')
  @NotSensitive()
  @RequireAnyPermission(ANY_RADIOLOGY)
  @ApiOperation({ summary: 'The dashboard blocks the caller may see (one call)' })
  homeBlocks(@Req() req: HttpReq) {
    return this.home.home(actorOf(req));
  }
}
