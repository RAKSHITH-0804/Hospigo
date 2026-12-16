import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthRateLimitedError, AuthRedisService } from '../auth/auth-redis.service';
import { RADIOLOGY_RATE_LIMITS, type RadiologyRateKind } from './radiology.config';

const KEY = 'radiology-rate-kind';

/** Marks a route as an upload, a share or an export. A route without the mark is not limited here. */
export const RadiologyRateClass = (kind: RadiologyRateKind) => SetMetadata(KEY, kind);

type Req = { ip?: string; auth?: { userId?: string; tenantId?: string } };
type Res = { setHeader(name: string, value: string): void };

function limitOf(kind: RadiologyRateKind): number {
  const cfg = RADIOLOGY_RATE_LIMITS[kind];
  const raw = Number(process.env[cfg.env]);
  return Number.isInteger(raw) && raw >= 1 ? raw : cfg.perMinute;
}

/**
 * The same Redis counter as the login limit, per person. It runs after the global guards, so only a signed-in person who
 * holds the permission uses up a limit. 429 with Retry-After when it is used up.
 */
@Injectable()
export class RadiologyRateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly redis: AuthRedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const kind = this.reflector.get<RadiologyRateKind | undefined>(KEY, context.getHandler());
    if (!kind) {
      return true;
    }
    const req = context.switchToHttp().getRequest<Req>();
    const subject = `${req.auth?.tenantId ?? '-'}:${req.auth?.userId ?? req.ip ?? 'anonymous'}`;
    try {
      await this.redis.consumeRate(
        `radiology-${kind}`,
        subject,
        limitOf(kind),
        RADIOLOGY_RATE_LIMITS.windowMs,
      );
    } catch (error) {
      if (error instanceof AuthRateLimitedError) {
        context
          .switchToHttp()
          .getResponse<Res>()
          .setHeader('Retry-After', String(error.retryAfterSec));
        throw new HttpException(
          {
            statusCode: 429,
            code: 'RADIOLOGY_RATE_LIMITED',
            message: 'Too many requests',
            error: 'Too Many Requests',
            retryAfterSec: error.retryAfterSec,
          },
          429,
        );
      }
      throw error;
    }
    return true;
  }
}
