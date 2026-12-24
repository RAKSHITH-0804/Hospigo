import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { invalid } from '../radiology-core/radiology-errors';
import { RADIOLOGY_AUDIT } from '../radiology-core/radiology.config';
import { HospitalSenderService, type SenderStatus } from '../messaging/hospital-sender.service';

export type RadiologySettingsView = {
  autoSend: boolean;
  /** Whether Indigo has set up the hospital's own WhatsApp number (a status only; never the credentials). */
  whatsapp: SenderStatus;
};

/**
 * The hospital's Radiology settings. For now one switch: "send reports automatically" (on until an admin turns it off).
 * There is at most one row per hospital, made the first time an admin changes it; with no row the default (on) applies.
 */
@Injectable()
export class RadiologySettingsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly senders: HospitalSenderService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** For the code that sends: the value inside a transaction that is already open. */
  async autoSendIn(tx: TenantTx, tenantId: string): Promise<boolean> {
    const row = await tx.radiologySetting.findFirst({
      where: { tenantId },
      select: { autoSend: true },
    });
    return row ? row.autoSend : true;
  }

  async get(actor: RadiologyActor): Promise<RadiologySettingsView> {
    const [autoSend, whatsapp] = await Promise.all([
      this.tenantDb.withTenant((tx) => this.autoSendIn(tx, actor.tenantId)),
      this.senders.status(),
    ]);
    return { autoSend, whatsapp };
  }

  async update(actor: RadiologyActor, body: unknown): Promise<RadiologySettingsView> {
    const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    if (typeof b.autoSend !== 'boolean') {
      return invalid('autoSend', 'REQUIRED');
    }
    const autoSend = b.autoSend;
    const now = this.clock.now();
    await this.tenantDb.withTenant(async (tx) => {
      const existing = await tx.radiologySetting.findFirst({
        where: { tenantId: actor.tenantId },
        select: { autoSend: true },
      });
      const before = existing ? existing.autoSend : true;
      // one statement: two admins saving at the same moment cannot make two rows
      await tx.radiologySetting.upsert({
        where: { tenantId: actor.tenantId },
        create: { tenantId: actor.tenantId, autoSend, updatedBy: actor.userId },
        update: { autoSend, updatedBy: actor.userId, updatedAt: now },
      });
      if (before !== autoSend) {
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            branchId: actor.branchId,
            action: RADIOLOGY_AUDIT.settingsChange,
            entityType: 'radiology_settings',
            entityId: actor.tenantId,
            // the name of the setting and its new state: no personal values exist here
            metadata: { changed: ['autoSend'], autoSend },
          },
        });
      }
    });
    return this.get(actor);
  }
}
