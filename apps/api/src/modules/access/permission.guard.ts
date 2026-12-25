import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import { getContext, requireContext } from '../../common/request-context';
import { AccessService } from './access.service';
import {
  AUTHENTICATED_ONLY_KEY,
  REQUIRE_MODULE_KEY,
  REQUIRE_PERMISSION_KEY,
  VISITING_DOCTOR_ROUTE_KEY,
  type RequirePermissionMeta,
} from './permission.decorators';

const FORBIDDEN_BODY = {
  statusCode: 403,
  message: 'Forbidden',
  error: 'Forbidden',
} as const;

/**
 * Second global guard (after AuthGuard). Deny-by-default for HTTP routes that
 * lack @Public, @AuthenticatedOnly, or @RequirePermission.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  private readonly logger = new Logger(PermissionGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly access: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const permission = this.reflector.getAllAndOverride<RequirePermissionMeta | undefined>(
      REQUIRE_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );
    const authenticatedOnly = this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_ONLY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const markers = [Boolean(isPublic), Boolean(permission), Boolean(authenticatedOnly)].filter(
      Boolean,
    ).length;
    if (markers > 1) {
      this.logger.warn('Route has more than one access marker');
      throw new ForbiddenException(FORBIDDEN_BODY);
    }
    if (markers === 0) {
      this.logger.warn('Route has no access marker (denied by default)');
      throw new ForbiddenException(FORBIDDEN_BODY);
    }

    if (isPublic) {
      return true;
    }
    // A hospital token made before a promotion or a new password is refused (401) on every route.
    if (getContext()?.kind === 'HOSPITAL') {
      const visitingOnly = await this.access.requireCurrentToken();
      // an outside doctor's login reaches only its own few routes, permission or not
      if (
        visitingOnly &&
        !this.reflector.getAllAndOverride<boolean>(VISITING_DOCTOR_ROUTE_KEY, [
          context.getHandler(),
          context.getClass(),
        ])
      ) {
        this.logger.warn('Route is closed to a visiting doctor login');
        throw new ForbiddenException(FORBIDDEN_BODY);
      }
    }
    if (authenticatedOnly) {
      return true;
    }

    // RequirePermission path
    let ctx;
    try {
      ctx = requireContext();
    } catch {
      throw new ForbiddenException(FORBIDDEN_BODY);
    }
    if (ctx.kind !== 'HOSPITAL' || !ctx.tenantId || !ctx.activeBranchId || !permission) {
      this.logger.warn('RequirePermission refused (non-hospital or missing branch)');
      throw new ForbiddenException(FORBIDDEN_BODY);
    }

    const required = this.reflector.getAllAndOverride<string | undefined>(REQUIRE_MODULE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (required && !(await this.access.moduleEnabled(ctx.activeBranchId, required))) {
      this.logger.warn(`Module off for code=${required}`);
      throw new ForbiddenException({
        statusCode: 403,
        code: 'MODULE_OFF',
        module: required,
        message: 'This module is switched off for this branch.',
        error: 'Forbidden',
      });
    }

    if (permission.anyOf) {
      const branchId = ctx.activeBranchId;
      // Any ONE alternative that passes (module on AND permission held) lets the caller in.
      for (const option of permission.anyOf) {
        const moduleOn =
          !option.module || (await this.access.moduleEnabled(ctx.activeBranchId, option.module));
        if (moduleOn && (await this.access.can(option.code, ctx.activeBranchId, option.module))) {
          return true;
        }
      }
      // Say "module off" only when EVERY alternative is off; otherwise it is a plain refusal.
      const states = await Promise.all(
        permission.anyOf.map((o) =>
          o.module ? this.access.moduleEnabled(branchId, o.module) : true,
        ),
      );
      if (states.every((on) => !on)) {
        throw new ForbiddenException({
          statusCode: 403,
          code: 'MODULE_OFF',
          module: permission.anyOf[0]!.module,
          message: 'This module is switched off for this branch.',
          error: 'Forbidden',
        });
      }
      this.logger.warn('Permission denied for any-of route');
      throw new ForbiddenException(FORBIDDEN_BODY);
    }

    if (permission.module) {
      const moduleOn = await this.access.moduleEnabled(ctx.activeBranchId, permission.module);
      if (!moduleOn) {
        this.logger.warn(`Module off for code=${permission.module}`);
        throw new ForbiddenException({
          statusCode: 403,
          code: 'MODULE_OFF',
          module: permission.module,
          message: 'This module is switched off for this branch.',
          error: 'Forbidden',
        });
      }
    }

    const allowed = await this.access.can(permission.code, ctx.activeBranchId, permission.module);
    if (!allowed) {
      this.logger.warn(`Permission denied for code=${permission.code}`);
      throw new ForbiddenException(FORBIDDEN_BODY);
    }
    return true;
  }
}
