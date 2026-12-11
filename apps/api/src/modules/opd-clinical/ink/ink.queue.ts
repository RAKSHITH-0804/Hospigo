import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import type { ApiEnv } from '../../../config/env';
import { INK_CONFIG as C } from './ink.config';

/** What the background job needs: ids only, never the writing. */
export type InkJobData = {
  tenantId: string;
  branchId: string;
  userId: string;
  inkId: string;
};

export const INK_QUEUE = Symbol('INK_QUEUE');

export interface InkQueue {
  add(data: InkJobData): Promise<void>;
}

/** The conversion queue on Redis (same Redis as the mail queue). */
@Injectable()
export class BullInkQueue implements InkQueue, OnModuleDestroy {
  private readonly logger = new Logger(BullInkQueue.name);
  private readonly connection: Redis;
  private readonly queue: Queue<InkJobData>;

  constructor(config: ConfigService<ApiEnv, true>) {
    this.connection = new Redis(config.getOrThrow('REDIS_URL', { infer: true }), {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    });
    this.queue = new Queue<InkJobData>(C.queueName, {
      connection: this.connection,
      defaultJobOptions: {
        attempts: C.jobAttempts,
        removeOnComplete: C.removeOnCompleteCount,
        removeOnFail: C.removeOnFailCount,
      },
    });
  }

  async add(data: InkJobData): Promise<void> {
    await this.queue.add('convert', data);
    this.logger.log(`Handwriting job queued ink=${data.inkId}`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close().catch(() => undefined);
    await this.connection.quit().catch(() => undefined);
  }
}
