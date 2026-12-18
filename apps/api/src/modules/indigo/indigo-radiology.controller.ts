import { Body, Controller, Get, HttpCode, Param, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import type { AccessClaims, HqAccessClaims } from '../auth/token.types';
import { IndigoRadiologyService } from './indigo-radiology.service';
import { NotSensitive } from '../activity/activity.decorators';

type HttpReq = { auth?: AccessClaims };
const hqId = (req: HttpReq): string => (req.auth as HqAccessClaims).userId;

/** Radiology R1: the kinds of scan Indigo switches on for ONE hospital. Every route needs an Indigo (HQ) token. */
@ApiTags('indigo-console')
@ApiBearerAuth()
@Controller('indigo/hospitals')
@TokenKinds('HQ')
export class IndigoRadiologyController {
  constructor(private readonly radiology: IndigoRadiologyService) {}

  @Get(':id/radiology/modalities')
  @NotSensitive()
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'The kinds of scan switched on for a hospital' })
  list(@Req() req: HttpReq, @Param('id') id: string) {
    return this.radiology.list(hqId(req), id);
  }

  @Put(':id/radiology/modalities')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({
    summary: 'Set the kinds of scan a hospital offers (the others are switched off)',
  })
  set(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.radiology.set(hqId(req), id, body);
  }
}
