import { Inject, Injectable, Logger } from '@nestjs/common';
import { getContext } from '../../common/request-context';
import { createHash, randomUUID } from 'crypto';
import type { Readable } from 'stream';
import { HqPrismaService } from '../../database/hq-prisma.service';
import { TenantDb } from '../../database/tenant-db';
import { ImageRefused, sniffImage } from '../images/image-sniff';
import { opdError, OpdErrorCode } from '../opd-visits/opd-visit.errors';
import { STORAGE_SERVICE, StorageService } from '../storage/storage.service';
import { HQ_PHOTO_PREFIX, PHOTO_LIMITS, PHOTO_TYPES, USER_PHOTO_AUDIT } from './user-photos.config';

type PhotoFile = {
  stream: Readable;
  contentType: string;
  byteSize: number;
  sha256: string;
};

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Profile photos of hospital staff and of HQ people. The bytes go through StorageService with a sha256;
 * the type is decided from the real bytes (JPG or PNG), never from the name or the declared type.
 * Nothing here has a public address: a photo is served only to a signed-in person of the same hospital
 * (HQ photos only to HQ people).
 */
@Injectable()
export class UserPhotosService {
  private readonly logger = new Logger(UserPhotosService.name);

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly hq: HqPrismaService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
  ) {}

  /** Checks the bytes of an upload; a refusal is `400 SETTINGS_INVALID { field: 'file', reason }`. */
  inspect(bytes: Buffer | undefined) {
    if (!bytes) {
      throw opdError(400, OpdErrorCode.SETTINGS_INVALID, { field: 'file', reason: 'REQUIRED' });
    }
    try {
      return sniffImage(bytes, { ...PHOTO_LIMITS, types: PHOTO_TYPES });
    } catch (error) {
      if (error instanceof ImageRefused) {
        throw opdError(400, OpdErrorCode.SETTINGS_INVALID, { field: 'file', reason: error.reason });
      }
      throw error;
    }
  }

  // ---- hospital staff -------------------------------------------------------------------------

  async replaceMine(actor: { tenantId: string; userId: string }, bytes: Buffer | undefined) {
    const sniffed = this.inspect(bytes);
    const data = bytes!;
    const key = `user-photos/${randomUUID()}`;
    const sha256 = createHash('sha256').update(data).digest('hex');
    await this.storage.put(actor.tenantId, key, data);
    let oldKey: string | null = null;
    try {
      await this.tenantDb.withTenant(async (tx) => {
        const row = await tx.userPhoto.findFirst({
          where: { tenantId: actor.tenantId, userId: actor.userId },
        });
        oldKey = row?.storageKey ?? null;
        const values = {
          storageKey: key,
          contentType: sniffed.contentType,
          byteSize: data.length,
          sha256,
        };
        if (row) {
          await tx.userPhoto.update({ where: { id: row.id }, data: values });
        } else {
          await tx.userPhoto.create({
            data: { tenantId: actor.tenantId, userId: actor.userId, ...values },
          });
        }
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            action: oldKey ? USER_PHOTO_AUDIT.change : USER_PHOTO_AUDIT.add,
            entityType: USER_PHOTO_AUDIT.entityType,
            entityId: actor.userId,
            // the audit keeps that a photo changed, never the picture
            metadata: { contentType: sniffed.contentType, byteSize: data.length },
          },
        });
      });
    } catch (error) {
      await this.storage.delete(actor.tenantId, key).catch((e: Error) => {
        this.logger.warn(`Could not remove an unused photo file: ${e.message}`);
      });
      throw error;
    }
    if (oldKey) {
      await this.storage.delete(actor.tenantId, oldKey).catch((e: Error) => {
        this.logger.warn(`Could not delete the replaced photo file: ${e.message}`);
      });
    }
    return { sha256 };
  }

  async removeMine(actor: { tenantId: string; userId: string }): Promise<void> {
    const oldKey = await this.tenantDb.withTenant(async (tx) => {
      const row = await tx.userPhoto.findFirst({
        where: { tenantId: actor.tenantId, userId: actor.userId },
      });
      if (!row?.storageKey) {
        return null;
      }
      await tx.userPhoto.update({
        where: { id: row.id },
        data: { storageKey: null, contentType: null, byteSize: null, sha256: null },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: USER_PHOTO_AUDIT.remove,
          entityType: USER_PHOTO_AUDIT.entityType,
          entityId: actor.userId,
        },
      });
      return row.storageKey;
    });
    if (oldKey) {
      await this.storage.delete(actor.tenantId, oldKey).catch((e: Error) => {
        this.logger.warn(`Could not delete the removed photo file: ${e.message}`);
      });
    }
  }

  /** A photo of someone of the SAME hospital (row level security keeps other hospitals out). */
  async openOfUser(
    actor: { tenantId: string; userId: string },
    userId: string,
  ): Promise<PhotoFile> {
    if (!ID.test(userId)) {
      throw opdError(404, OpdErrorCode.SETTINGS_NOT_FOUND);
    }
    const { row, active } = await this.tenantDb.withTenant(async (tx) => ({
      row: await tx.userPhoto.findFirst({ where: { tenantId: actor.tenantId, userId } }),
      // a switched-off person keeps a working token for a while: this route asks for no permission
      active: (
        await tx.user.findFirst({
          where: { id: actor.userId, tenantId: actor.tenantId },
          select: { isActive: true },
        })
      )?.isActive,
    }));
    if (!active || !row?.storageKey) {
      throw opdError(404, OpdErrorCode.SETTINGS_NOT_FOUND);
    }
    return this.read(actor.tenantId, row);
  }

  // ---- HQ people ------------------------------------------------------------------------------

  async replaceHq(hqUserId: string, bytes: Buffer | undefined) {
    const sniffed = this.inspect(bytes);
    const data = bytes!;
    const key = `user-photos/${randomUUID()}`;
    const sha256 = createHash('sha256').update(data).digest('hex');
    await this.storage.put(HQ_PHOTO_PREFIX, key, data);
    const values = {
      storageKey: key,
      contentType: sniffed.contentType,
      byteSize: data.length,
      sha256,
    };
    let oldKey: string | null = null;
    try {
      const row = await this.hq.hqUserPhoto.findUnique({ where: { hqUserId } });
      oldKey = row?.storageKey ?? null;
      if (row) {
        await this.hq.hqUserPhoto.update({ where: { id: row.id }, data: values });
      } else {
        await this.hq.hqUserPhoto.create({ data: { hqUserId, ...values } });
      }
      await this.hqLine(hqUserId, oldKey ? USER_PHOTO_AUDIT.change : USER_PHOTO_AUDIT.add);
    } catch (error) {
      await this.storage.delete(HQ_PHOTO_PREFIX, key).catch(() => undefined);
      throw error;
    }
    if (oldKey) {
      await this.storage.delete(HQ_PHOTO_PREFIX, oldKey).catch((e: Error) => {
        this.logger.warn(`Could not delete the replaced HQ photo file: ${e.message}`);
      });
    }
    return { sha256 };
  }

  async removeHq(hqUserId: string): Promise<void> {
    const row = await this.hq.hqUserPhoto.findUnique({ where: { hqUserId } });
    if (!row?.storageKey) {
      return;
    }
    await this.hq.hqUserPhoto.update({
      where: { id: row.id },
      data: { storageKey: null, contentType: null, byteSize: null, sha256: null },
    });
    await this.hqLine(hqUserId, USER_PHOTO_AUDIT.remove);
    await this.storage.delete(HQ_PHOTO_PREFIX, row.storageKey).catch((e: Error) => {
      this.logger.warn(`Could not delete the removed HQ photo file: ${e.message}`);
    });
  }

  async openOfHq(hqUserId: string): Promise<PhotoFile> {
    if (!ID.test(hqUserId)) {
      throw opdError(404, OpdErrorCode.SETTINGS_NOT_FOUND);
    }
    const row = await this.hq.hqUserPhoto.findUnique({ where: { hqUserId } });
    if (!row?.storageKey) {
      throw opdError(404, OpdErrorCode.SETTINGS_NOT_FOUND);
    }
    return this.read(HQ_PHOTO_PREFIX, row);
  }

  /** HQ's own log keeps that a photo changed, never the picture. */
  private async hqLine(hqUserId: string, action: string) {
    await this.hq.hqActivityLog.createMany({
      data: [
        {
          hqUserId,
          tenantId: null,
          action,
          entityType: USER_PHOTO_AUDIT.entityType,
          entityId: hqUserId,
          detail: {},
          requestId: getContext()?.requestId ?? null,
        },
      ],
    });
  }

  private async read(
    prefix: string,
    row: {
      storageKey: string | null;
      contentType: string | null;
      byteSize: number | null;
      sha256: string | null;
    },
  ): Promise<PhotoFile> {
    try {
      const stream = await this.storage.get(prefix, row.storageKey!);
      return {
        stream,
        contentType: row.contentType!,
        byteSize: row.byteSize!,
        sha256: row.sha256!,
      };
    } catch {
      throw opdError(404, OpdErrorCode.SETTINGS_NOT_FOUND);
    }
  }
}
