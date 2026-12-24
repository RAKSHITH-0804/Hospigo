import { ForbiddenException, Injectable } from '@nestjs/common';
import { HqPrismaService } from '../../database/hq-prisma.service';
import { HospitalSenderService, parseSenderBody } from '../messaging/hospital-sender.service';
import { HqPermissionsService } from './hq-permissions.service';
import { HqScopeService } from './hq-scope.service';

export const MESSAGING_AUDIT = {
  senderChange: 'MESSAGING_SENDER_CHANGE',
  senderClear: 'MESSAGING_SENDER_CLEAR',
} as const;

/**
 * The hospital's own WhatsApp sender, set up by Indigo. Same rule as the module switch: permission hq.modules, and the
 * hospital must be one the HQ user may see. The audit rows say what changed (number, credentials, on or off) and never
 * the number or the credentials themselves.
 */
@Injectable()
export class IndigoMessagingService {
  constructor(
    private readonly hq: HqPrismaService,
    private readonly scope: HqScopeService,
    private readonly perms: HqPermissionsService,
    private readonly senders: HospitalSenderService,
  ) {}

  private async need(hqUserId: string, hospitalId: string): Promise<void> {
    await this.perms.require(hqUserId, 'hq.modules');
    const visible = await this.scope.hospitals(hqUserId);
    if (!visible.some((h) => h.id === hospitalId)) {
      throw new ForbiddenException();
    }
  }

  async status(hqUserId: string, hospitalId: string) {
    await this.need(hqUserId, hospitalId);
    return this.senders.statusForHospital(hospitalId);
  }

  async set(hqUserId: string, hospitalId: string, body: unknown) {
    await this.need(hqUserId, hospitalId);
    const input = parseSenderBody(body, true);
    const changed = await this.senders.setForHospital(hospitalId, hqUserId, input);
    await this.audit(hqUserId, hospitalId, MESSAGING_AUDIT.senderChange, { ...changed });
    return this.senders.statusForHospital(hospitalId);
  }

  async clear(hqUserId: string, hospitalId: string) {
    await this.need(hqUserId, hospitalId);
    const result = await this.senders.clearForHospital(hospitalId, hqUserId);
    await this.audit(hqUserId, hospitalId, MESSAGING_AUDIT.senderClear, { ...result });
    return this.senders.statusForHospital(hospitalId);
  }

  private async audit(
    hqUserId: string,
    hospitalId: string,
    action: string,
    metadata: Record<string, boolean>,
  ): Promise<void> {
    await this.hq.auditLog.createMany({
      data: [
        {
          tenantId: hospitalId,
          actorUserId: null,
          action,
          entityType: 'hospital',
          entityId: hospitalId,
          metadata: { hqUserId, channel: 'WHATSAPP', ...metadata } as object,
        },
      ],
    });
    await this.perms.activity(hqUserId, hospitalId, action, 'hospital', hospitalId, metadata);
  }
}
