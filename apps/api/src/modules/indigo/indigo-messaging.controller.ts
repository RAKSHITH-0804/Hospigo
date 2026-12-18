import { Body, Controller, Delete, Get, HttpCode, Param, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import type { AccessClaims, HqAccessClaims } from '../auth/token.types';
import { IndigoMessagingService } from './indigo-messaging.service';
import { NotSensitive } from '../activity/activity.decorators';

type HttpReq = { auth?: AccessClaims };
const hqId = (req: HttpReq): string => (req.auth as HqAccessClaims).userId;

/** The hospital's own WhatsApp sender. Every route needs an Indigo (HQ) token; no route ever returns the credentials. */
@ApiTags('indigo-console')
@ApiBearerAuth()
@Controller('indigo/hospitals')
@TokenKinds('HQ')
export class IndigoMessagingController {
  constructor(private readonly messaging: IndigoMessagingService) {}

  @Get(':id/messaging/whatsapp')
  @NotSensitive()
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Status of the hospital WhatsApp sender (never the credentials)' })
  status(@Req() req: HttpReq, @Param('id') id: string) {
    return this.messaging.status(hqId(req), id);
  }

  @Put(':id/messaging/whatsapp')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({
    summary:
      'Set or change the hospital WhatsApp sender (number, credentials, on or off). Credentials may be left out to keep the stored ones.',
  })
  set(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.messaging.set(hqId(req), id, body);
  }

  @Delete(':id/messaging/whatsapp')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({
    summary: 'Remove the hospital WhatsApp sender (number and credentials are wiped)',
  })
  clear(@Req() req: HttpReq, @Param('id') id: string) {
    return this.messaging.clear(hqId(req), id);
  }
}
