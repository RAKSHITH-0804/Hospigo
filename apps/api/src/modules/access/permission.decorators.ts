import { SetMetadata } from '@nestjs/common';

export const REQUIRE_PERMISSION_KEY = 'access:requirePermission';
export const AUTHENTICATED_ONLY_KEY = 'access:authenticatedOnly';

export type RequirePermissionOptions = {
  /** Optional module code checked via AccessService.can(..., moduleCode). */
  module?: string;
};

export type RequirePermissionMeta = {
  code: string;
  module?: string;
  /**
   * Set by RequireAnyPermission: the route is open to a caller who passes ANY of these (each with its
   * own module switch). `code` and `module` then repeat the first one.
   */
  anyOf?: ReadonlyArray<{ code: string; module?: string }>;
};

/** Require AccessService.can(code, activeBranchId, module) for HOSPITAL callers. */
export const RequirePermission = (
  code: string,
  options?: RequirePermissionOptions,
): MethodDecorator & ClassDecorator =>
  SetMetadata(REQUIRE_PERMISSION_KEY, {
    code,
    module: options?.module,
  } satisfies RequirePermissionMeta);

/**
 * Explicit marker: any signed-in user of the allowed token kinds; no permission check.
 * Routes with none of @Public / @AuthenticatedOnly / @RequirePermission are denied.
 */
export const AuthenticatedOnly = (): MethodDecorator & ClassDecorator =>
  SetMetadata(AUTHENTICATED_ONLY_KEY, true);

/**
 * Like RequirePermission, but the caller needs only ONE of the listed permissions (each checked with its
 * own module switch). Used by the shared Excel upload, which both OPD and Pharmacy staff may use for the
 * list they own. The service behind the route must still check what each permission may touch.
 */
export const RequireAnyPermission = (
  options: ReadonlyArray<{ code: string; module?: string }>,
): MethodDecorator & ClassDecorator =>
  SetMetadata(REQUIRE_PERMISSION_KEY, {
    code: options[0]!.code,
    module: options[0]!.module,
    anyOf: options,
  } satisfies RequirePermissionMeta);
