import { randomUUID } from 'node:crypto';
import { HttpException, Injectable } from '@nestjs/common';
import { runWithContext } from '../../common/request-context';
import { SecretBox } from '../../common/secret-box';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import type { MessageChannel, MessageSenderAccount } from './message.provider';

export const SENDER_CHANNEL: MessageChannel = 'WHATSAPP';

/** What a hospital (and the Indigo console) may see about a sender. Never the credentials, never the whole number. */
export type SenderStatus = {
  channel: 'WHATSAPP';
  /** NOT_SET_UP: Indigo has not set it up. ON: reports are sent from the hospital's number. OFF: set up but switched off. */
  state: 'NOT_SET_UP' | 'ON' | 'OFF';
  /** The last digits of the sender number, so the hospital can tell which number is meant. */
  endsWith: string | null;
};

export type SenderInput = {
  senderNumber: string;
  /** Null on a change that keeps the stored credentials. */
  credentials: string | null;
  enabled: boolean;
};

const bad = (field: string, reason: string): HttpException =>
  new HttpException({ statusCode: 400, code: 'INDIGO_INVALID', field, reason }, 400);

/** The number as E.164 (+ and 8 to 15 digits), from what Indigo typed (spaces and dashes allowed, 10 digits means India). */
export function parseSenderNumber(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw bad('senderNumber', 'REQUIRED');
  }
  const compact = raw.replace(/[\s-]/g, '');
  const candidate = /^\d{10}$/.test(compact) ? `+91${compact}` : compact;
  if (!/^\+[1-9]\d{7,14}$/.test(candidate)) {
    throw bad('senderNumber', 'NUMBER_INVALID');
  }
  return candidate;
}

export function parseSenderBody(body: unknown, keepAllowed: boolean): SenderInput {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const senderNumber = parseSenderNumber(b.senderNumber);
  if (typeof b.enabled !== 'boolean') {
    throw bad('enabled', 'REQUIRED');
  }
  let credentials: string | null = null;
  if (b.credentials !== undefined && b.credentials !== null && b.credentials !== '') {
    if (
      typeof b.credentials !== 'string' ||
      b.credentials.length < 8 ||
      b.credentials.length > 2000
    ) {
      throw bad('credentials', 'CREDENTIALS_INVALID');
    }
    credentials = b.credentials;
  } else if (!keepAllowed) {
    throw bad('credentials', 'REQUIRED');
  }
  return { senderNumber, credentials, enabled: b.enabled };
}

/**
 * The hospital's own WhatsApp sender. Indigo sets it up (the console calls the ...ForHospital methods, which work through
 * the hospital's own database door); the hospital's code only reads the status, and the report sender opens the
 * credentials for one send. The credentials are sealed with the key in the environment: without the key nothing can be
 * stored and nothing is opened, so a report is saved and marked "not sent: no WhatsApp number set up".
 */
@Injectable()
export class HospitalSenderService {
  constructor(private readonly tenantDb: TenantDb) {}

  /** The status for the caller's own hospital (a hospital screen). */
  async status(): Promise<SenderStatus> {
    return this.tenantDb.withTenant(async (tx) => this.statusIn(tx));
  }

  /** The same for ONE hospital, read through that hospital's own database door (Indigo console). */
  async statusForHospital(tenantId: string): Promise<SenderStatus> {
    return this.inHospital(tenantId, () => this.status());
  }

  /**
   * The sender to send from, or null: not set up, switched off, or no key to open it with. Opened for the moment of a send;
   * the caller must never log or return it.
   */
  async resolve(): Promise<MessageSenderAccount | null> {
    const box = SecretBox.fromEnv();
    if (!box) {
      return null;
    }
    return this.tenantDb.withTenant(async (tx) => {
      const row = await tx.hospitalMessageSender.findFirst({
        where: { channel: SENDER_CHANNEL, enabled: true },
        select: { senderNumber: true, credentialsSealed: true },
      });
      if (!row?.senderNumber || !row.credentialsSealed) {
        return null;
      }
      const credentials = box.open(row.credentialsSealed);
      return credentials === null ? null : { senderNumber: row.senderNumber, credentials };
    });
  }

  /** Indigo sets (or changes) the sender. Returns the status and what changed, never a value. */
  async setForHospital(tenantId: string, hqUserId: string, input: SenderInput) {
    const box = SecretBox.fromEnv();
    if (!box) {
      throw new HttpException({ statusCode: 503, code: 'MESSAGING_KEY_MISSING' }, 503);
    }
    return this.inHospital(tenantId, () =>
      this.tenantDb.withTenant(async (tx) => {
        const existing = await tx.hospitalMessageSender.findFirst({
          where: { tenantId, channel: SENDER_CHANNEL },
          select: { id: true, senderNumber: true, credentialsSealed: true, enabled: true },
        });
        if (input.credentials === null && !existing?.credentialsSealed) {
          throw bad('credentials', 'REQUIRED');
        }
        const sealed = input.credentials !== null ? box.seal(input.credentials) : null;
        const data = {
          senderNumber: input.senderNumber,
          enabled: input.enabled,
          changedBy: hqUserId,
          ...(sealed !== null ? { credentialsSealed: sealed } : {}),
        };
        if (existing) {
          await tx.hospitalMessageSender.update({ where: { id: existing.id }, data });
        } else {
          await tx.hospitalMessageSender.create({
            data: { tenantId, channel: SENDER_CHANNEL, ...data, credentialsSealed: sealed },
          });
        }
        return {
          numberChanged: existing?.senderNumber !== input.senderNumber,
          credentialsChanged: sealed !== null,
          enabledBefore: existing?.enabled ?? false,
          enabledAfter: input.enabled,
        };
      }),
    );
  }

  /** Indigo removes the sender: the number and credentials are wiped and it is off (the row stays). */
  async clearForHospital(tenantId: string, hqUserId: string): Promise<{ wasSetUp: boolean }> {
    return this.inHospital(tenantId, () =>
      this.tenantDb.withTenant(async (tx) => {
        const existing = await tx.hospitalMessageSender.findFirst({
          where: { tenantId, channel: SENDER_CHANNEL },
          select: { id: true, senderNumber: true },
        });
        if (!existing) {
          return { wasSetUp: false };
        }
        await tx.hospitalMessageSender.update({
          where: { id: existing.id },
          data: {
            senderNumber: null,
            credentialsSealed: null,
            enabled: false,
            changedBy: hqUserId,
          },
        });
        return { wasSetUp: existing.senderNumber !== null };
      }),
    );
  }

  private async statusIn(tx: TenantTx): Promise<SenderStatus> {
    const row = await tx.hospitalMessageSender.findFirst({
      where: { channel: SENDER_CHANNEL },
      select: { senderNumber: true, enabled: true },
    });
    if (!row?.senderNumber) {
      return { channel: 'WHATSAPP', state: 'NOT_SET_UP', endsWith: null };
    }
    return {
      channel: 'WHATSAPP',
      state: row.enabled ? 'ON' : 'OFF',
      endsWith: row.senderNumber.slice(-4),
    };
  }

  private inHospital<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    return runWithContext(
      { tenantId, userId: null, kind: 'HOSPITAL', activeBranchId: null, requestId: randomUUID() },
      fn,
    );
  }
}
