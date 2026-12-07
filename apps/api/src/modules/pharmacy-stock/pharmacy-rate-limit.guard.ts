import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthRateLimitedError, AuthRedisService } from '../auth/auth-redis.service';
import { PHARMACY_RATE_LIMITS, type PharmacyRateKind } from './pharmacy-stock.config';

const KEY = 'pharmacy-rate-kind';

/** Marks a route as an upload or an export (every other POST, PUT or PATCH is a write; a plain GET is not limited). */
export const PharmacyRateClass = (kind: PharmacyRateKind) => SetMetadata(KEY, kind);

type Req = { method: string; ip?: string; auth?: { userId?: string; tenantId?: string } };
type Res = { setHeader(name: string, value: string): void };

function limitOf(kind: PharmacyRateKind): number {
  const cfg = PHARMACY_RATE_LIMITS[kind];
  const raw = Number(process.env[cfg.env]);
  return Number.isInteger(raw) && raw >= 1 ? raw : cfg.perMinute;
}

/**
 * The same Redis counter as the login limit, per person. It runs after the global guards, so only a signed-in person
 * who holds the permission uses up a limit. 429 with Retry-After when it is used up.
 */
@Injectable()
export class PharmacyRateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly redis: AuthRedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Req>();
    const marked = this.reflector.get<PharmacyRateKind | undefined>(KEY, context.getHandler());
    const kind = marked ?? (req.method === 'GET' || req.method === 'HEAD' ? null : 'write');
    if (!kind) return true;
    const subject = `${req.auth?.tenantId ?? '-'}:${req.auth?.userId ?? req.ip ?? 'anonymous'}`;
    try {
      await this.redis.consumeRate(
        `pharmacy-${kind}`,
        subject,
        limitOf(kind),
        PHARMACY_RATE_LIMITS.windowMs,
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
            code: 'PHARMACY_RATE_LIMITED',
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
