import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import Redis from 'ioredis';
import type { ApiEnv } from '../../config/env';
import { AUTH_REDIS_KEY_PREFIX, type AuthConfig } from './auth.config';

export class AuthRateLimitedError extends Error {
  constructor(readonly retryAfterSec: number) {
    super('AUTH_RATE_LIMITED');
    this.name = 'AuthRateLimitedError';
  }
}

export type AuthLockNamespace = 'login' | 'cpw';

/**
 * Login/refresh rate limit and account lockout (Redis).
 * Fail closed: any Redis error refuses the operation.
 * Keys use prefix hospigo:auth: (overridable in tests via setKeyPrefix).
 * Change-password lockout uses a separate sub-prefix: {prefix}cpw:
 */
@Injectable()
export class AuthRedisService implements OnModuleDestroy {
  private readonly logger = new Logger(AuthRedisService.name);
  private readonly redis: Redis;
  private readonly auth: AuthConfig;
  private keyPrefix = AUTH_REDIS_KEY_PREFIX;

  constructor(config: ConfigService<ApiEnv, true>) {
    this.auth = config.getOrThrow('auth', { infer: true });
    this.redis = new Redis(config.getOrThrow('REDIS_URL', { infer: true }), {
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
      lazyConnect: false,
    });
    this.redis.on('error', (err) => {
      this.logger.warn(`Auth Redis error: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  /** Test-only: isolate keys and allow flush of this prefix. */
  setKeyPrefix(prefix: string): void {
    this.keyPrefix = prefix.endsWith(':') ? prefix : `${prefix}:`;
  }

  getKeyPrefix(): string {
    return this.keyPrefix;
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit().catch(() => undefined);
  }

  /**
   * A fixed-window counter for any route (the same Redis mechanism as the login limit): refuses the call after `limit`
   * calls of this subject in this window. Fail closed on a Redis error.
   */
  async consumeRate(
    scope: string,
    subject: string,
    limit: number,
    windowMs: number,
  ): Promise<void> {
    const key = `${this.keyPrefix}rl:${scope}:${subject}`;
    try {
      const count = await this.redis.incr(key);
      if (count === 1) {
        await this.redis.pexpire(key, windowMs);
      }
      if (count > limit) {
        const ttlMs = await this.redis.pttl(key);
        throw new AuthRateLimitedError(
          Math.max(1, Math.ceil((ttlMs > 0 ? ttlMs : windowMs) / 1000)),
        );
      }
    } catch (error) {
      if (error instanceof AuthRateLimitedError) {
        throw error;
      }
      this.failClosed(error);
    }
  }

  async assertIpAllowed(ip: string): Promise<void> {
    const key = `${this.keyPrefix}ip:${ip}`;
    try {
      const count = await this.redis.incr(key);
      if (count === 1) {
        await this.redis.pexpire(key, this.auth.ipRateLimitWindowMs);
      }
      if (count > this.auth.ipRateLimitPerMinute) {
        const ttlMs = await this.redis.pttl(key);
        const retryAfterSec = Math.max(
          1,
          Math.ceil((ttlMs > 0 ? ttlMs : this.auth.ipRateLimitWindowMs) / 1000),
        );
        throw new AuthRateLimitedError(retryAfterSec);
      }
    } catch (error) {
      if (error instanceof AuthRateLimitedError) {
        throw error;
      }
      this.failClosed(error);
    }
  }

  /**
   * Account lockout key stores only a hash of normalized code+email (or hq:email).
   * Never stores raw email.
   */
  accountKeyMaterial(accessCode: string | null, email: string): string {
    const normalized = `${(accessCode ?? '').trim().toLowerCase()}|${email.trim().toLowerCase()}`;
    return createHash('sha256').update(normalized, 'utf8').digest('hex');
  }

  /** Change-password lockout: sha256(tenantId|userId) or sha256(hq|userId). */
  changePasswordKeyMaterial(
    kind: 'hospital' | 'hq',
    tenantId: string | null,
    userId: string,
  ): string {
    const material = kind === 'hospital' ? `${tenantId}|${userId}` : `hq|${userId}`;
    return createHash('sha256').update(material, 'utf8').digest('hex');
  }

  async isAccountLocked(accountHash: string, ns: AuthLockNamespace = 'login'): Promise<boolean> {
    try {
      const locked = await this.redis.get(this.lockKey(ns, accountHash));
      return locked !== null;
    } catch (error) {
      this.failClosed(error);
    }
  }

  async recordFailure(
    accountHash: string,
    ns: AuthLockNamespace = 'login',
  ): Promise<{ locked: boolean }> {
    try {
      const failKey = this.failKey(ns, accountHash);
      const count = await this.redis.incr(failKey);
      if (count === 1) {
        await this.redis.pexpire(failKey, this.auth.loginFailureWindowMs);
      }
      if (count >= this.auth.loginMaxFailures) {
        await this.redis.set(this.lockKey(ns, accountHash), '1', 'PX', this.auth.loginLockoutMs);
        await this.redis.del(failKey);
        return { locked: true };
      }
      return { locked: false };
    } catch (error) {
      this.failClosed(error);
    }
  }

  async clearFailures(accountHash: string, ns: AuthLockNamespace = 'login'): Promise<void> {
    try {
      await this.redis.del(this.failKey(ns, accountHash), this.lockKey(ns, accountHash));
    } catch (error) {
      this.failClosed(error);
    }
  }

  /** SHA-256 of E.164 phone — never put raw phone in Redis keys. */
  phoneKeyMaterial(phoneE164: string): string {
    return createHash('sha256').update(phoneE164.trim(), 'utf8').digest('hex');
  }

  /** Per-IP OTP request limit under `{prefix}otp:ip:{ip}`. */
  async assertOtpIpAllowed(ip: string): Promise<void> {
    const key = `${this.keyPrefix}otp:ip:${ip}`;
    try {
      const count = await this.redis.incr(key);
      if (count === 1) {
        await this.redis.pexpire(key, this.auth.otpIpRateLimitWindowMs);
      }
      if (count > this.auth.otpIpRateLimitPerMinute) {
        const ttlMs = await this.redis.pttl(key);
        const retryAfterSec = Math.max(
          1,
          Math.ceil((ttlMs > 0 ? ttlMs : this.auth.otpIpRateLimitWindowMs) / 1000),
        );
        throw new AuthRateLimitedError(retryAfterSec);
      }
    } catch (error) {
      if (error instanceof AuthRateLimitedError) {
        throw error;
      }
      this.failClosed(error);
    }
  }

  /**
   * Resend cooldown under `{prefix}otp:cool:{phoneHash}`.
   * Returns retryAfterSec when still cooling down.
   */
  async assertOtpResendAllowed(phoneHash: string): Promise<void> {
    const key = `${this.keyPrefix}otp:cool:${phoneHash}`;
    try {
      const exists = await this.redis.get(key);
      if (exists !== null) {
        const ttlMs = await this.redis.pttl(key);
        const retryAfterSec = Math.max(
          1,
          Math.ceil((ttlMs > 0 ? ttlMs : this.auth.otpResendCooldownSec * 1000) / 1000),
        );
        throw new AuthRateLimitedError(retryAfterSec);
      }
    } catch (error) {
      if (error instanceof AuthRateLimitedError) {
        throw error;
      }
      this.failClosed(error);
    }
  }

  async markOtpResendCooldown(phoneHash: string): Promise<void> {
    const key = `${this.keyPrefix}otp:cool:${phoneHash}`;
    try {
      await this.redis.set(key, '1', 'PX', this.auth.otpResendCooldownSec * 1000);
    } catch (error) {
      this.failClosed(error);
    }
  }

  /** Hourly per-phone OTP request cap under `{prefix}otp:hour:{phoneHash}`. */
  async assertOtpPhoneHourlyAllowed(phoneHash: string): Promise<void> {
    const key = `${this.keyPrefix}otp:hour:${phoneHash}`;
    const windowMs = 60 * 60 * 1000;
    try {
      const count = await this.redis.incr(key);
      if (count === 1) {
        await this.redis.pexpire(key, windowMs);
      }
      if (count > this.auth.otpMaxRequestsPerPhonePerHour) {
        const ttlMs = await this.redis.pttl(key);
        const retryAfterSec = Math.max(1, Math.ceil((ttlMs > 0 ? ttlMs : windowMs) / 1000));
        throw new AuthRateLimitedError(retryAfterSec);
      }
    } catch (error) {
      if (error instanceof AuthRateLimitedError) {
        throw error;
      }
      this.failClosed(error);
    }
  }

  /**
   * Per-account forgot-password throttle (hash of code+email or hq|email).
   * Namespace: {prefix}reset:req:{hash}
   */
  async assertResetAccountAllowed(accountHash: string): Promise<void> {
    const key = `${this.keyPrefix}reset:req:${accountHash}`;
    try {
      const count = await this.redis.incr(key);
      if (count === 1) {
        await this.redis.pexpire(key, this.auth.resetRequestWindowMs);
      }
      if (count > this.auth.resetMaxRequestsPerWindow) {
        const ttlMs = await this.redis.pttl(key);
        const retryAfterSec = Math.max(
          1,
          Math.ceil((ttlMs > 0 ? ttlMs : this.auth.resetRequestWindowMs) / 1000),
        );
        throw new AuthRateLimitedError(retryAfterSec);
      }
    } catch (error) {
      if (error instanceof AuthRateLimitedError) {
        throw error;
      }
      this.failClosed(error);
    }
  }

  /**
   * Test helper: Redis PTTL in ms for fail/lock keys (-2 missing, -1 no expiry).
   */
  async getFailLockTtlMs(
    accountHash: string,
    ns: AuthLockNamespace = 'login',
  ): Promise<{ failMs: number; lockMs: number }> {
    try {
      const [failMs, lockMs] = await Promise.all([
        this.redis.pttl(this.failKey(ns, accountHash)),
        this.redis.pttl(this.lockKey(ns, accountHash)),
      ]);
      return { failMs, lockMs };
    } catch (error) {
      this.failClosed(error);
    }
  }

  // ---- one-time codes of signed-in staff (password and email change): a hash per person and purpose

  private staffOtpKey(key: string): string {
    return `${this.keyPrefix}staffotp:${key}`;
  }

  /** Stores a fresh code record (replacing an older one) that lives `ttlSec` seconds. */
  async putStaffOtp(key: string, fields: Record<string, string>, ttlSec: number): Promise<void> {
    const redisKey = this.staffOtpKey(key);
    try {
      await this.redis
        .multi()
        .del(redisKey)
        .hset(redisKey, { ...fields, attempts: '0' })
        .expire(redisKey, ttlSec)
        .exec();
    } catch (error) {
      this.failClosed(error);
    }
  }

  async getStaffOtp(key: string): Promise<Record<string, string> | null> {
    try {
      const row = await this.redis.hgetall(this.staffOtpKey(key));
      return Object.keys(row).length === 0 ? null : row;
    } catch (error) {
      this.failClosed(error);
    }
  }

  /** One more try, counted atomically so parallel guesses cannot beat the limit. */
  async bumpStaffOtpAttempts(key: string): Promise<number> {
    try {
      return await this.redis.hincrby(this.staffOtpKey(key), 'attempts', 1);
    } catch (error) {
      this.failClosed(error);
    }
  }

  /** Removes the code. true only for the one caller that removed it (a code works once). */
  async dropStaffOtp(key: string): Promise<boolean> {
    try {
      return (await this.redis.del(this.staffOtpKey(key))) > 0;
    } catch (error) {
      this.failClosed(error);
    }
  }

  /** Delete only keys under the current prefix (tests). */
  async clearPrefixKeys(): Promise<void> {
    const pattern = `${this.keyPrefix}*`;
    let cursor = '0';
    do {
      const [next, keys] = await this.redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
      cursor = next;
      if (keys.length > 0) {
        await this.redis.del(...keys);
      }
    } while (cursor !== '0');
  }

  private nsBase(ns: AuthLockNamespace): string {
    return ns === 'cpw' ? `${this.keyPrefix}cpw:` : this.keyPrefix;
  }

  private failKey(ns: AuthLockNamespace, accountHash: string): string {
    return `${this.nsBase(ns)}fail:${accountHash}`;
  }

  private lockKey(ns: AuthLockNamespace, accountHash: string): string {
    return `${this.nsBase(ns)}lock:${accountHash}`;
  }

  private failClosed(error: unknown): never {
    this.logger.warn(
      `Auth Redis unavailable (fail-closed): ${error instanceof Error ? error.message : String(error)}`,
    );
    throw new ServiceUnavailableException('Authentication temporarily unavailable');
  }
}
