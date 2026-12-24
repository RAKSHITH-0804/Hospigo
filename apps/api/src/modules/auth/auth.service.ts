import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import type { ApiEnv } from '../../config/env';
import { getContext, requireContext, runWithContext } from '../../common/request-context';
import { HqPrismaService } from '../../database/hq-prisma.service';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { ActivityService } from '../activity/activity.service';
import { cancelUnusedLinks, endSessions, lockLinks } from '../staff/account-guard';
import type { AuthConfig } from './auth.config';
import { AuthRedisService } from './auth-redis.service';
import { authFailed } from './auth.errors';
import { HospitalLoginHelper } from './hospital-login.helper';
import { canSwitchBranches, userHasHospitalScope } from './hospital-scope';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import type { AccessClaims, HospitalAccessClaims, HqAccessClaims } from './token.types';
import { isHospitalTokenType, isHqTokenType } from './token.types';

export type TokenPairResponse = {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  mustChangePassword: boolean;
};

export type AuthMeBranch = {
  id: string;
  name: string;
  isMain: boolean;
};

export type AuthMeModule = {
  code: string;
  name: string;
};

export type AuthMeResponse = {
  id: string;
  displayName: string;
  email: string;
  kind: 'HOSPITAL' | 'HQ';
  hospitalName: string | null;
  activeBranchId: string | null;
  activeBranchName: string | null;
  roleCodes: string[];
  mustChangePassword: boolean;
  /** Short tag of the current profile photo (changes with the picture), or null when there is none. */
  photoVersion: string | null;
  /** Hospital only: branches with an active membership. Empty for HQ. */
  branches: AuthMeBranch[];
  /**
   * Hospital only: modules enabled for the active branch
   * (subscription + branch_modules flags, same rules as AccessService).
   * Empty for HQ.
   */
  enabledModules: AuthMeModule[];
  /**
   * Hospital only: permission codes allowed on the active branch
   * (AccessService snapshot / can() without a module gate). Empty for HQ.
   */
  permissions: string[];
  /** True when the person has a branch switcher: hospital-wide, or two or more branches of their own. HQ: false. */
  canSwitchBranch: boolean;
  /** True when the person holds an active hospital-wide role (not just several branches). HQ: false. */
  hospitalWide: boolean;
};

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly auth: AuthConfig;

  constructor(
    private readonly hospitalLoginHelper: HospitalLoginHelper,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly tenantDb: TenantDb,
    private readonly hqPrisma: HqPrismaService,
    private readonly redis: AuthRedisService,
    private readonly access: AccessService,
    private readonly activity: ActivityService,
    config: ConfigService<ApiEnv, true>,
  ) {
    this.auth = config.getOrThrow('auth', { infer: true });
  }

  async hospitalLogin(
    input: { accessCode: string; email: string; password: string },
    meta: { ip: string; userAgent: string | undefined },
  ): Promise<TokenPairResponse> {
    await this.redis.assertIpAllowed(meta.ip);
    const accountHash = this.redis.accountKeyMaterial(input.accessCode, input.email);
    if (await this.redis.isAccountLocked(accountHash)) {
      await this.passwords.burnVerifyTime();
      authFailed();
    }

    const result = await this.hospitalLoginHelper.attempt(input);
    if (!result.ok) {
      await this.loginFailedLine(result);
      const { locked } = await this.redis.recordFailure(accountHash);
      if (locked) {
        if (result.tenantId && result.branchId) {
          await runWithContext(
            {
              tenantId: result.tenantId,
              userId: result.userId ?? null,
              kind: 'HOSPITAL',
              activeBranchId: result.branchId,
              requestId: randomUUID(),
            },
            async () => {
              await this.auditHospital('AUTH_LOCKOUT', {
                userId: result.userId,
                branchId: result.branchId!,
              });
            },
          );
        } else {
          this.logger.warn(
            `Hospital login lockout triggered accountHash=${accountHash.slice(0, 12)}`,
          );
        }
      }
      authFailed();
    }

    await this.redis.clearFailures(accountHash);

    return runWithContext(
      {
        tenantId: result.tenantId,
        userId: result.userId,
        kind: 'HOSPITAL',
        activeBranchId: result.branchId,
        requestId: randomUUID(),
      },
      async () => {
        await this.tenantDb.withTenant((tx) =>
          tx.user.update({
            where: { id: result.userId },
            data: { lastLoginAt: new Date() },
          }),
        );

        if (result.mustChangePassword) {
          const accessToken = this.tokens.signHospitalAccess({
            tenantId: result.tenantId,
            userId: result.userId,
            branchId: result.branchId,
            tokenType: 'CHANGE_PASSWORD_HOSPITAL',
            tokenVersion: result.tokenVersion,
          });
          await this.auditHospital('AUTH_LOGIN_SUCCESS', {
            userId: result.userId,
            branchId: result.branchId,
            metadata: { mustChangePassword: true },
          });
          return {
            accessToken,
            expiresIn: this.tokens.accessExpiresInSec('CHANGE_PASSWORD_HOSPITAL'),
            mustChangePassword: true,
          };
        }

        const pair = await this.createHospitalSession({
          tenantId: result.tenantId,
          userId: result.userId,
          branchId: result.branchId,
          tokenVersion: result.tokenVersion,
          ip: meta.ip,
          userAgent: meta.userAgent,
        });
        await this.auditHospital('AUTH_LOGIN_SUCCESS', {
          userId: result.userId,
          branchId: result.branchId,
          metadata: { mustChangePassword: false },
        });
        return pair;
      },
    );
  }

  async hqLogin(
    input: { email: string; password: string },
    meta: { ip: string; userAgent: string | undefined },
  ): Promise<TokenPairResponse> {
    await this.redis.assertIpAllowed(meta.ip);
    const accountHash = this.redis.accountKeyMaterial(null, `hq|${input.email}`);
    if (await this.redis.isAccountLocked(accountHash)) {
      await this.passwords.burnVerifyTime();
      this.logger.warn(`HQ login failed (locked) emailHash=${shortEmailHash(input.email)}`);
      authFailed();
    }

    const email = input.email.trim().toLowerCase();
    const user = await this.hqPrisma.hqUser.findUnique({ where: { email } });
    if (!user || !user.isActive) {
      await this.hqAuthLine(user?.id ?? null, 'AUTH_LOGIN_FAILED', 'FAILURE', 401);
      await this.passwords.burnVerifyTime();
      const { locked } = await this.redis.recordFailure(accountHash);
      this.logger.warn(
        `HQ login failed emailHash=${shortEmailHash(email)}${locked ? ' lockout' : ''}`,
      );
      authFailed();
    }

    const ok = await this.passwords.verify(user.passwordHash, input.password);
    if (!ok) {
      await this.hqAuthLine(user.id, 'AUTH_LOGIN_FAILED', 'FAILURE', 401);
      const { locked } = await this.redis.recordFailure(accountHash);
      this.logger.warn(
        `HQ login failed emailHash=${shortEmailHash(email)}${locked ? ' lockout' : ''}`,
      );
      authFailed();
    }

    await this.redis.clearFailures(accountHash);
    await this.hqPrisma.hqUser.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    if (user.mustChangePassword) {
      const accessToken = this.tokens.signHqAccess({
        userId: user.id,
        tokenType: 'CHANGE_PASSWORD_HQ',
      });
      await this.hqAuthLine(user.id, 'AUTH_LOGIN_SUCCESS', 'SUCCESS', 200);
      this.logger.log(`HQ login success (must change password) userId=${user.id}`);
      return {
        accessToken,
        expiresIn: this.tokens.accessExpiresInSec('CHANGE_PASSWORD_HQ'),
        mustChangePassword: true,
      };
    }

    const pair = await this.createHqSession({
      userId: user.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    await this.hqAuthLine(user.id, 'AUTH_LOGIN_SUCCESS', 'SUCCESS', 200);
    this.logger.log(`HQ login success userId=${user.id}`);
    return pair;
  }

  async refresh(
    refreshToken: string,
    meta: { ip: string; userAgent: string | undefined },
  ): Promise<TokenPairResponse> {
    await this.redis.assertIpAllowed(meta.ip);
    const parts = this.tokens.parseRefreshToken(refreshToken);
    if (!parts) {
      authFailed();
    }

    if (parts.kind === 'hospital') {
      try {
        return await this.refreshHospital(parts, meta);
      } catch (error) {
        await this.hospitalAuthLine({
          tenantId: parts.tenantId,
          action: 'AUTH_REFRESH_FAILED',
          result: 'FAILURE',
          statusCode: 401,
        });
        throw error;
      }
    }
    if (parts.kind === 'hq') {
      try {
        return await this.refreshHq(parts, meta);
      } catch (error) {
        await this.hqAuthLine(null, 'AUTH_REFRESH_FAILED', 'FAILURE', 401);
        throw error;
      }
    }
    // Patient refresh belongs on /patient/auth/refresh only.
    authFailed();
  }

  /**
   * Logout is @Public and requires a valid refresh token in the body.
   * Safer than requiring a Bearer access token: expired access tokens can still
   * revoke the session; possession of the refresh secret is enough to end it.
   * Idempotent: unknown/already-revoked tokens return success.
   */
  async logout(refreshToken: string): Promise<{ ok: true }> {
    const parts = this.tokens.parseRefreshToken(refreshToken);
    if (!parts) {
      return { ok: true };
    }
    if (parts.kind === 'hospital') {
      await runWithContext(
        {
          tenantId: parts.tenantId,
          userId: null,
          kind: 'HOSPITAL',
          activeBranchId: null,
          requestId: randomUUID(),
        },
        async () => {
          await this.tenantDb.withTenant(async (tx) => {
            const session = await tx.authSession.findFirst({
              where: { id: parts.sessionId },
            });
            if (!session) {
              return;
            }
            if (
              !this.tokens.verifyRefreshSecret(parts.secret, session.tokenHash) ||
              session.revokedAt
            ) {
              return;
            }
            await tx.authSession.update({
              where: { id: session.id },
              data: { revokedAt: new Date() },
            });
            // who signed out, in the same transaction as the end of the session
            await tx.auditLog.create({
              data: {
                tenantId: parts.tenantId,
                actorUserId: session.userId,
                branchId: session.branchId,
                action: 'AUTH_LOGOUT',
                entityType: 'auth',
                entityId: session.userId,
                module: 'AUTH',
                actionType: 'LOGOUT',
                source: 'AUTH',
              },
            });
          });
        },
      );
      return { ok: true };
    }

    if (parts.kind === 'patient') {
      // Patient logout is /patient/auth/logout only.
      return { ok: true };
    }

    const session = await this.hqPrisma.hqAuthSession.findUnique({
      where: { id: parts.sessionId },
    });
    if (
      session &&
      this.tokens.verifyRefreshSecret(parts.secret, session.tokenHash) &&
      !session.revokedAt
    ) {
      await this.hqPrisma.hqAuthSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      await this.hqAuthLine(session.userId, 'AUTH_LOGOUT', 'SUCCESS', 200);
    }
    return { ok: true };
  }

  async changePassword(
    claims: AccessClaims,
    input: { currentPassword: string; newPassword: string },
    meta: { ip: string; userAgent: string | undefined },
  ): Promise<TokenPairResponse> {
    await this.redis.assertIpAllowed(meta.ip);

    const check = this.passwords.validatePlainPassword(input.newPassword);
    if (!check.ok) {
      throw new BadRequestException(`Password rejected: ${check.reason}`);
    }

    if (isHospitalTokenType(claims.tokenType)) {
      const hospitalClaims = claims as HospitalAccessClaims;
      const accountHash = this.redis.changePasswordKeyMaterial(
        'hospital',
        hospitalClaims.tenantId,
        hospitalClaims.userId,
      );
      if (await this.redis.isAccountLocked(accountHash, 'cpw')) {
        await this.passwords.burnVerifyTime();
        authFailed();
      }

      return runWithContext(
        {
          tenantId: hospitalClaims.tenantId,
          userId: hospitalClaims.userId,
          kind: 'HOSPITAL',
          activeBranchId: hospitalClaims.branchId,
          requestId: randomUUID(),
        },
        async () => {
          const user = await this.tenantDb.withTenant((tx) =>
            tx.user.findFirst({ where: { id: hospitalClaims.userId } }),
          );
          // the number the token was made with: a promotion since then ends this change
          if (!user || !user.isActive || user.tokenVersion !== hospitalClaims.tokenVersion) {
            authFailed();
          }
          const ok = await this.passwords.verify(user.passwordHash, input.currentPassword);
          if (!ok) {
            const { locked } = await this.redis.recordFailure(accountHash, 'cpw');
            if (locked) {
              await this.auditHospital('AUTH_LOCKOUT', {
                userId: user.id,
                branchId: hospitalClaims.branchId,
                metadata: { source: 'change-password' },
              });
            }
            authFailed();
          }
          await this.redis.clearFailures(accountHash, 'cpw');
          const passwordHash = await this.passwords.hash(input.newPassword);
          const tokenVersion = hospitalClaims.tokenVersion + 1;
          await this.tenantDb.withTenant(async (tx) => {
            await lockLinks(tx, hospitalClaims.tenantId, user.id);
            // saved only if nothing happened to the account while the passwords were being checked
            const saved = await tx.user.updateMany({
              where: { id: user.id, tokenVersion: hospitalClaims.tokenVersion },
              data: {
                passwordHash,
                mustChangePassword: false,
                passwordChangedAt: new Date(),
                tokenVersion,
              },
            });
            if (saved.count !== 1) {
              authFailed();
            }
            await endSessions(tx, hospitalClaims.tenantId, user.id);
            // an older reset or activation link must not replace the password just set
            await cancelUnusedLinks(tx, hospitalClaims.tenantId, user.id);
          });
          await this.auditHospital('AUTH_PASSWORD_CHANGE', {
            userId: user.id,
            branchId: hospitalClaims.branchId,
          });
          // exactly the number written above, never one read again
          return this.createHospitalSession({
            tenantId: hospitalClaims.tenantId,
            userId: user.id,
            branchId: hospitalClaims.branchId,
            tokenVersion,
            ip: meta.ip,
            userAgent: meta.userAgent,
          });
        },
      );
    }

    if (!isHqTokenType(claims.tokenType)) {
      authFailed();
    }
    const hqClaims = claims as HqAccessClaims;
    const accountHash = this.redis.changePasswordKeyMaterial('hq', null, hqClaims.userId);
    if (await this.redis.isAccountLocked(accountHash, 'cpw')) {
      await this.passwords.burnVerifyTime();
      this.logger.warn(`HQ change-password locked userId=${hqClaims.userId}`);
      authFailed();
    }

    const user = await this.hqPrisma.hqUser.findUnique({ where: { id: hqClaims.userId } });
    if (!user || !user.isActive) {
      authFailed();
    }
    const ok = await this.passwords.verify(user.passwordHash, input.currentPassword);
    if (!ok) {
      await this.hqAuthLine(user.id, 'AUTH_PASSWORD_CHANGE_FAILED', 'FAILURE', 401);
      const { locked } = await this.redis.recordFailure(accountHash, 'cpw');
      this.logger.warn(`HQ change-password failed userId=${user.id}${locked ? ' lockout' : ''}`);
      authFailed();
    }
    await this.redis.clearFailures(accountHash, 'cpw');
    const passwordHash = await this.passwords.hash(input.newPassword);
    await this.hqPrisma.hqUser.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
      },
    });
    await this.hqPrisma.hqAuthSession.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.hqPrisma.hqAuthActionToken.updateMany({
      where: { hqUserId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    await this.hqAuthLine(user.id, 'AUTH_PASSWORD_CHANGE', 'SUCCESS', 200);
    this.logger.log(`HQ password change userId=${user.id}`);
    return this.createHqSession({
      userId: user.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  async me(claims: AccessClaims): Promise<AuthMeResponse> {
    if (isHospitalTokenType(claims.tokenType)) {
      const hospitalClaims = claims as HospitalAccessClaims;
      return runWithContext(
        {
          tenantId: hospitalClaims.tenantId,
          userId: hospitalClaims.userId,
          kind: 'HOSPITAL',
          activeBranchId: hospitalClaims.branchId,
          tokenVersion: hospitalClaims.tokenVersion,
          requestId: randomUUID(),
          // the permissions the guard loaded for this request: one load, not two
          accessMemo: getContext()?.accessMemo,
        },
        async () => {
          const data = await this.tenantDb.withTenant(async (tx) => {
            const user = await tx.user.findFirst({
              where: { id: hospitalClaims.userId },
              include: {
                hospital: { select: { name: true } },
                userBranches: {
                  where: { isActive: true },
                  include: {
                    branch: { select: { id: true, name: true, isMain: true, isActive: true } },
                  },
                },
                roleAssignments: {
                  where: { isActive: true },
                  include: { role: { select: { code: true, isActive: true } } },
                },
              },
            });
            if (!user) {
              return null;
            }

            const branches = user.userBranches
              .filter((ub) => ub.branch.isActive)
              .map((ub) => ({
                id: ub.branch.id,
                name: ub.branch.name,
                isMain: ub.branch.isMain,
              }))
              .sort((a, b) => a.name.localeCompare(b.name));

            // Read the active branch directly: a hospital-wide user (branch switcher) may be
            // on a branch where they have no membership row. RLS limits this to the hospital.
            const activeBranch = await tx.branch.findFirst({
              where: { id: hospitalClaims.branchId },
              select: { id: true, name: true },
            });

            const photo = await tx.userPhoto.findFirst({
              where: { userId: hospitalClaims.userId },
              select: { sha256: true },
            });

            const subscribed = await tx.hospitalModuleSubscription.findMany({
              where: { isActive: true },
              select: { moduleId: true },
            });
            const subscribedIds = new Set(subscribed.map((s) => s.moduleId));

            const moduleRows = await tx.branchModule.findMany({
              where: {
                branchId: hospitalClaims.branchId,
                isActive: true,
                enabledByIndigo: true,
                restrictedByHospital: false,
                module: { isActive: true },
              },
              include: { module: { select: { id: true, code: true, name: true } } },
            });
            const enabledModules = moduleRows
              .filter((row) => subscribedIds.has(row.moduleId))
              .map((row) => ({ code: row.module.code, name: row.module.name }))
              .sort((a, b) => a.code.localeCompare(b.code));

            // The roles above were read now, so the token's number is checked once more after them.
            const now = await tx.user.findFirst({
              where: { id: hospitalClaims.userId },
              select: { tokenVersion: true },
            });
            if (now?.tokenVersion !== hospitalClaims.tokenVersion) {
              return null;
            }

            return {
              user,
              branches,
              photoVersion: photo?.sha256 ? photo.sha256.slice(0, 12) : null,
              activeBranchId: activeBranch?.id ?? hospitalClaims.branchId,
              activeBranchName: activeBranch?.name ?? null,
              enabledModules,
              canSwitchBranch: user.isActive && (await canSwitchBranches(tx, user.id)),
              hospitalWide: user.isActive && (await userHasHospitalScope(tx, user.id)),
            };
          });
          if (!data) {
            authFailed();
          }
          const roleCodes = [
            ...new Set(
              data.user.roleAssignments
                .filter((a) => a.role.isActive)
                .map((a) => a.role.code)
                .sort(),
            ),
          ];
          const permissions = await this.access.permissionCodesForActiveBranch();
          return {
            id: data.user.id,
            displayName: data.user.displayName,
            email: data.user.email,
            kind: 'HOSPITAL' as const,
            hospitalName: data.user.hospital.name,
            activeBranchId: data.activeBranchId,
            activeBranchName: data.activeBranchName,
            roleCodes,
            mustChangePassword: data.user.mustChangePassword,
            photoVersion: data.photoVersion,
            branches: data.branches,
            enabledModules: data.enabledModules,
            permissions,
            canSwitchBranch: data.canSwitchBranch,
            hospitalWide: data.hospitalWide,
          };
        },
      );
    }

    if (!isHqTokenType(claims.tokenType)) {
      authFailed();
    }
    const hqClaims = claims as HqAccessClaims;
    const user = await this.hqPrisma.hqUser.findUnique({ where: { id: hqClaims.userId } });
    if (!user) {
      authFailed();
    }
    const hqPhoto = await this.hqPrisma.hqUserPhoto.findUnique({
      where: { hqUserId: user.id },
      select: { sha256: true },
    });
    return {
      id: user.id,
      displayName: user.displayName,
      email: user.email,
      kind: 'HQ',
      hospitalName: null,
      activeBranchId: null,
      activeBranchName: null,
      // 'OWNER' in the database is the HQ Admin, 'EMPLOYEE' is HQ Staff (Phase 2.2 names)
      roleCodes: [user.indigoRole === 'EMPLOYEE' ? 'HQ_STAFF' : 'HQ_ADMIN'],
      mustChangePassword: user.mustChangePassword,
      photoVersion: hqPhoto?.sha256 ? hqPhoto.sha256.slice(0, 12) : null,
      branches: [],
      enabledModules: [],
      permissions: [],
      canSwitchBranch: false,
      hospitalWide: false,
    };
  }

  private async refreshHospital(
    parts: { tenantId: string; sessionId: string; secret: string },
    meta: { ip: string; userAgent: string | undefined },
  ): Promise<TokenPairResponse> {
    return runWithContext(
      {
        tenantId: parts.tenantId,
        userId: null,
        kind: 'HOSPITAL',
        activeBranchId: null,
        requestId: randomUUID(),
      },
      async () => {
        const outcome = await this.tenantDb.withTenant(async (tx) => {
          const session = await tx.authSession.findFirst({
            where: { id: parts.sessionId },
          });
          if (!session) {
            return { type: 'fail' as const };
          }
          if (!this.tokens.verifyRefreshSecret(parts.secret, session.tokenHash)) {
            return { type: 'fail' as const };
          }
          if (session.revokedAt || session.replacedById) {
            await tx.authSession.updateMany({
              where: { familyId: session.familyId, revokedAt: null },
              data: { revokedAt: new Date() },
            });
            return {
              type: 'reuse' as const,
              userId: session.userId,
              branchId: session.branchId,
            };
          }
          if (session.expiresAt.getTime() <= Date.now()) {
            await tx.authSession.update({
              where: { id: session.id },
              data: { revokedAt: new Date() },
            });
            return { type: 'fail' as const };
          }

          const user = await tx.user.findFirst({ where: { id: session.userId } });
          const branch = await tx.branch.findFirst({ where: { id: session.branchId } });
          const hospital = await tx.hospital.findFirst({ where: { id: parts.tenantId } });
          if (
            !user?.isActive ||
            // a promotion or a new password since the session was made
            user.tokenVersion !== session.userTokenVersion ||
            !branch?.isActive ||
            !hospital ||
            hospital.status !== 'ACTIVE' ||
            !hospital.isActive
          ) {
            await tx.authSession.updateMany({
              where: { familyId: session.familyId, revokedAt: null },
              data: { revokedAt: new Date() },
            });
            return { type: 'fail' as const };
          }

          // A session needs an active membership of its branch OR an active hospital-wide
          // role (branch switcher; same rule as AccessService). Re-checked on every refresh:
          // losing both revokes the whole family.
          const member = await tx.userBranch.findFirst({
            where: { userId: user.id, branchId: branch.id, isActive: true },
          });
          if (!member && !(await userHasHospitalScope(tx, user.id))) {
            await tx.authSession.updateMany({
              where: { familyId: session.familyId, revokedAt: null },
              data: { revokedAt: new Date() },
            });
            return { type: 'fail' as const };
          }

          // Take the session atomically BEFORE issuing the next one: a concurrent rotation
          // (refresh or branch switch) that got there first leaves count 0, which is treated
          // as reuse. Never two live sessions from one refresh token.
          const claimed = await tx.authSession.updateMany({
            where: { id: session.id, revokedAt: null, replacedById: null },
            data: { revokedAt: new Date(), lastUsedAt: new Date() },
          });
          if (claimed.count !== 1) {
            await tx.authSession.updateMany({
              where: { familyId: session.familyId, revokedAt: null },
              data: { revokedAt: new Date() },
            });
            return {
              type: 'reuse' as const,
              userId: session.userId,
              branchId: session.branchId,
            };
          }

          const newSession = await tx.authSession.create({
            data: {
              tenantId: parts.tenantId,
              userId: user.id,
              branchId: branch.id,
              tokenHash: 'pending',
              familyId: session.familyId,
              expiresAt: new Date(Date.now() + this.auth.refreshTokenTtlSec * 1000),
              ip: meta.ip,
              userAgent: meta.userAgent,
              userTokenVersion: session.userTokenVersion,
            },
          });
          const issued = this.tokens.issueRefreshToken({
            kind: 'hospital',
            tenantId: parts.tenantId,
            sessionId: newSession.id,
          });
          await tx.authSession.update({
            where: { id: newSession.id },
            data: { tokenHash: issued.tokenHash },
          });
          await tx.authSession.update({
            where: { id: session.id },
            data: { replacedById: newSession.id },
          });

          return {
            type: 'ok' as const,
            userId: user.id,
            branchId: branch.id,
            refreshToken: issued.raw,
            mustChangePassword: user.mustChangePassword,
            tokenVersion: session.userTokenVersion,
          };
        });

        if (outcome.type === 'reuse') {
          await this.auditHospital('AUTH_REFRESH_REUSE', {
            userId: outcome.userId,
            branchId: outcome.branchId,
          });
          authFailed();
        }
        if (outcome.type !== 'ok') {
          authFailed();
        }

        const accessToken = this.tokens.signHospitalAccess({
          tenantId: parts.tenantId,
          userId: outcome.userId,
          branchId: outcome.branchId,
          tokenVersion: outcome.tokenVersion,
        });
        return {
          accessToken,
          refreshToken: outcome.refreshToken,
          expiresIn: this.tokens.accessExpiresInSec('HOSPITAL'),
          mustChangePassword: outcome.mustChangePassword,
        };
      },
    );
  }

  private async refreshHq(
    parts: { sessionId: string; secret: string },
    meta: { ip: string; userAgent: string | undefined },
  ): Promise<TokenPairResponse> {
    const session = await this.hqPrisma.hqAuthSession.findUnique({
      where: { id: parts.sessionId },
    });
    if (!session || !this.tokens.verifyRefreshSecret(parts.secret, session.tokenHash)) {
      authFailed();
    }
    if (session.revokedAt || session.replacedById) {
      await this.hqPrisma.hqAuthSession.updateMany({
        where: { familyId: session.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      this.logger.warn(`HQ refresh reuse detected familyId=${session.familyId}`);
      authFailed();
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      await this.hqPrisma.hqAuthSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      authFailed();
    }

    const user = await this.hqPrisma.hqUser.findUnique({ where: { id: session.userId } });
    if (!user?.isActive) {
      await this.hqPrisma.hqAuthSession.updateMany({
        where: { familyId: session.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      authFailed();
    }

    const newSession = await this.hqPrisma.hqAuthSession.create({
      data: {
        userId: user.id,
        tokenHash: 'pending',
        familyId: session.familyId,
        expiresAt: new Date(Date.now() + this.auth.refreshTokenTtlSec * 1000),
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
    });
    const issued = this.tokens.issueRefreshToken({ kind: 'hq', sessionId: newSession.id });
    await this.hqPrisma.hqAuthSession.update({
      where: { id: newSession.id },
      data: { tokenHash: issued.tokenHash },
    });
    await this.hqPrisma.hqAuthSession.update({
      where: { id: session.id },
      data: {
        revokedAt: new Date(),
        replacedById: newSession.id,
        lastUsedAt: new Date(),
      },
    });

    const accessToken = this.tokens.signHqAccess({ userId: user.id });
    return {
      accessToken,
      refreshToken: issued.raw,
      expiresIn: this.tokens.accessExpiresInSec('HQ'),
      mustChangePassword: user.mustChangePassword,
    };
  }

  private async createHospitalSession(input: {
    tenantId: string;
    userId: string;
    branchId: string;
    ip: string;
    userAgent: string | undefined;
    tokenVersion: number;
  }): Promise<TokenPairResponse> {
    const familyId = randomUUID();
    const session = await this.tenantDb.withTenant((tx) =>
      tx.authSession.create({
        data: {
          tenantId: input.tenantId,
          userId: input.userId,
          branchId: input.branchId,
          tokenHash: 'pending',
          familyId,
          expiresAt: new Date(Date.now() + this.auth.refreshTokenTtlSec * 1000),
          ip: input.ip,
          userAgent: input.userAgent,
          userTokenVersion: input.tokenVersion,
        },
      }),
    );
    const issued = this.tokens.issueRefreshToken({
      kind: 'hospital',
      tenantId: input.tenantId,
      sessionId: session.id,
    });
    await this.tenantDb.withTenant((tx) =>
      tx.authSession.update({
        where: { id: session.id },
        data: { tokenHash: issued.tokenHash },
      }),
    );
    const accessToken = this.tokens.signHospitalAccess({
      tenantId: input.tenantId,
      userId: input.userId,
      branchId: input.branchId,
      tokenVersion: input.tokenVersion,
    });
    return {
      accessToken,
      refreshToken: issued.raw,
      expiresIn: this.tokens.accessExpiresInSec('HOSPITAL'),
      mustChangePassword: false,
    };
  }

  private async createHqSession(input: {
    userId: string;
    ip: string;
    userAgent: string | undefined;
  }): Promise<TokenPairResponse> {
    const familyId = randomUUID();
    const session = await this.hqPrisma.hqAuthSession.create({
      data: {
        userId: input.userId,
        tokenHash: 'pending',
        familyId,
        expiresAt: new Date(Date.now() + this.auth.refreshTokenTtlSec * 1000),
        ip: input.ip,
        userAgent: input.userAgent,
      },
    });
    const issued = this.tokens.issueRefreshToken({ kind: 'hq', sessionId: session.id });
    await this.hqPrisma.hqAuthSession.update({
      where: { id: session.id },
      data: { tokenHash: issued.tokenHash },
    });
    const accessToken = this.tokens.signHqAccess({ userId: input.userId });
    return {
      accessToken,
      refreshToken: issued.raw,
      expiresIn: this.tokens.accessExpiresInSec('HQ'),
      mustChangePassword: false,
    };
  }

  /** A failed hospital sign-in: in the hospital's log when the access code is known, else in HQ's own log. */
  private async loginFailedLine(failure: {
    tenantId?: string;
    branchId?: string;
    userId?: string;
  }): Promise<void> {
    if (failure.tenantId) {
      await this.hospitalAuthLine({
        tenantId: failure.tenantId,
        branchId: failure.branchId ?? null,
        userId: failure.userId ?? null,
        action: 'AUTH_LOGIN_FAILED',
        result: 'FAILURE',
        statusCode: 401,
      });
      return;
    }
    // an access code that belongs to no hospital: nothing about the person is kept, not even the typed email
    await this.activity
      .recordHqLine({
        action: 'AUTH_LOGIN_FAILED_UNKNOWN_HOSPITAL',
        entityType: 'auth',
        result: 'FAILURE',
        statusCode: 401,
        source: 'AUTH',
        module: 'AUTH',
        actionType: 'LOGIN',
      })
      .catch((error: Error) =>
        this.logger.error(`ACTIVITY LINE NOT WRITTEN (unknown hospital login): ${error.message}`),
      );
  }

  /** A sign-in event of a hospital person. A failed line is reported to the server log, never to the person. */
  private async hospitalAuthLine(input: {
    tenantId: string;
    branchId?: string | null;
    userId?: string | null;
    action: string;
    result: 'SUCCESS' | 'FAILURE';
    statusCode: number;
  }): Promise<void> {
    const ctx = {
      tenantId: input.tenantId,
      userId: input.userId ?? null,
      kind: 'HOSPITAL' as const,
      activeBranchId: input.branchId ?? null,
      requestId: randomUUID(),
    };
    await this.activity.failOpen(ctx, () =>
      this.activity.record(ctx, {
        action: input.action,
        entityType: 'auth',
        entityId: input.userId ?? null,
        result: input.result,
        statusCode: input.statusCode,
        source: 'AUTH',
        module: 'AUTH',
      }),
    );
  }

  /** A sign-in event of an HQ person. HQ lines stay fail-closed: if the line cannot be written, the action fails. */
  private async hqAuthLine(
    hqUserId: string | null,
    action: string,
    result: 'SUCCESS' | 'FAILURE',
    statusCode: number,
  ): Promise<void> {
    await this.activity.recordHqLine({
      hqUserId,
      action,
      entityType: 'auth',
      entityId: hqUserId,
      result,
      statusCode,
      source: 'AUTH',
      module: 'AUTH',
    });
  }

  private async auditHospital(
    action: string,
    input: {
      userId?: string;
      branchId: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    const ctx = requireContext();
    const tenantId = ctx.tenantId;
    if (!tenantId) {
      return;
    }
    const requestId = ctx.requestId ?? getContext()?.requestId ?? randomUUID();
    await this.tenantDb.withTenant((tx) =>
      tx.auditLog.create({
        data: {
          tenantId,
          actorUserId: input.userId ?? null,
          branchId: input.branchId,
          action,
          entityType: 'auth',
          entityId: input.userId ?? null,
          metadata: { requestId, ...input.metadata },
        },
      }),
    );
  }
}

function shortEmailHash(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase(), 'utf8').digest('hex').slice(0, 12);
}
