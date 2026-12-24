import { Body, Controller, Get, HttpCode, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, type HttpReq } from '../radiology-core/radiology-actor';
import {
  RADIOLOGY_MODULE_CODE as MODULE,
  RADIOLOGY_PERMISSION as P,
} from '../radiology-core/radiology.config';
import { RadiologySettingsService } from './radiology-settings.service';
import { NotSensitive } from '../activity/activity.decorators';

/** The hospital's Radiology settings (for now: send reports automatically). Changing needs radiology.settings.write. */
@ApiTags('radiology')
@ApiBearerAuth()
@Controller('radiology/settings')
@TokenKinds('HOSPITAL')
export class RadiologySettingsController {
  constructor(private readonly settings: RadiologySettingsService) {}

  @Get()
  @NotSensitive()
  @RequirePermission(P.settingsWrite, { module: MODULE })
  @ApiOperation({ summary: 'The Radiology settings of the hospital' })
  get(@Req() req: HttpReq) {
    return this.settings.get(actorOf(req));
  }

  @Put()
  @HttpCode(200)
  @RequirePermission(P.settingsWrite, { module: MODULE })
  @ApiOperation({ summary: 'Turn "send reports automatically" on or off' })
  update(@Req() req: HttpReq, @Body() body: unknown) {
    return this.settings.update(actorOf(req), body);
  }
}
