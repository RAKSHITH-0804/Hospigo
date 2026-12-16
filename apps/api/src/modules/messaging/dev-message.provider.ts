import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ApiEnv } from '../../config/env';
import type {
  MessageChannel,
  MessageDocument,
  MessageProvider,
  SendOptions,
} from './message.provider';

/**
 * Dev-only OTP delivery: logs the full message (including OTP) via Nest Logger.
 * Refuses to load when NODE_ENV=production.
 */
@Injectable()
export class DevMessageProvider implements MessageProvider, OnModuleInit {
  private readonly logger = new Logger(DevMessageProvider.name);

  constructor(private readonly config: ConfigService<ApiEnv, true>) {}

  onModuleInit(): void {
    const nodeEnv = this.config.getOrThrow('NODE_ENV', { infer: true });
    if (nodeEnv === 'production') {
      throw new Error('DevMessageProvider must not run when NODE_ENV=production');
    }
  }

  async send(
    channel: MessageChannel,
    phoneE164: string,
    text: string,
    options?: SendOptions,
  ): Promise<void> {
    if (options?.sender) {
      // a hospital's own message: no number and no credentials in the log
      this.logger.log(`[dev-message] channel=${channel} sender=hospital text=${text}`);
      return;
    }
    this.logger.log(`[dev-otp] channel=${channel} phone=${phoneE164} text=${text}`);
  }

  /** The dev driver only logs: the channel, the file's name, type and size. Never the number, the bytes or any credential. */
  async sendDocument(
    channel: MessageChannel,
    _phoneE164: string,
    document: MessageDocument,
    options?: SendOptions,
  ): Promise<void> {
    this.logger.log(
      `[dev-message] channel=${channel} sender=${options?.sender ? 'hospital' : 'indigo'} document=${document.filename} type=${document.contentType} bytes=${document.bytes.length}`,
    );
  }
}
