import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import Redis from 'ioredis';
import type { ApiEnv } from '../../../config/env';
import { INK_CONFIG as C } from './ink.config';
import { InkService } from './ink.service';
import type { InkJobData } from './ink.queue';

/** Runs the handwriting conversions, ONE at a time (concurrency 1); the engine itself runs in a worker thread. */
@Injectable()
export class InkProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InkProcessor.name);
  private worker: Worker<InkJobData> | undefined;
  private connection: Redis | undefined;

  constructor(
    private readonly ink: InkService,
    @Inject(ConfigService) private readonly config: ConfigService<ApiEnv, true>,
  ) {}

  onModuleInit(): void {
    this.connection = new Redis(this.config.getOrThrow('REDIS_URL', { infer: true }), {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    });
    this.worker = new Worker<InkJobData>(C.queueName, async (job) => this.ink.process(job.data), {
      connection: this.connection,
      concurrency: C.concurrency,
    });
    this.worker.on('failed', (job, err) => {
      this.logger.warn(`Handwriting job failed id=${job?.id ?? 'unknown'} err=${err.message}`);
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.connection?.quit().catch(() => undefined);
  }
}
