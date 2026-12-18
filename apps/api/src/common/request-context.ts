import { AsyncLocalStorage } from 'node:async_hooks';

export type RequestKind = 'HOSPITAL' | 'HQ' | 'PATIENT';

/**
 * Per-request ambient context. AuthGuard (Step 6a-1) fills this from access tokens
 * via enterWithContext. Access memoisation lives on this object only (never process-global).
 */
export type RequestContext = {
  tenantId: string | null;
  userId: string | null;
  kind: RequestKind;
  activeBranchId: string | null;
  requestId: string;
  /** The module of the route (set by the activity interceptor): the database stamps it on every audit line of the request. */
  activityModule?: string;
  /** The record the request opened or changed, as a code only (set by ActivityService.label). */
  activityLabel?: string;
  /**
   * Set only by the HQ "tenant door" (an Indigo person doing work FOR a hospital): who the person is, so that the
   * lines and batches written in the hospital are stamped with the real person and never with a hospital user.
   */
  hqActor?: {
    id: string;
    name: string;
    role: 'HQ_ADMIN' | 'HQ_STAFF';
    /** The hospital's technical owner (an active Super Admin): only the author column of a price row needs a hospital user. */
    ownerUserId?: string;
  };
  /** Request-scoped AccessService memo (keys are stable strings). */
  accessMemo?: Map<string, unknown>;
};

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithContext<T>(ctx: RequestContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

/**
 * Enter context for the remainder of the async resource (HTTP request).
 * Used by AuthGuard so TenantDb.withTenant works after canActivate returns.
 */
export function enterWithContext(ctx: RequestContext): void {
  storage.enterWith(ctx);
}

export function getContext(): RequestContext | undefined {
  return storage.getStore();
}

export function requireContext(): RequestContext {
  const ctx = storage.getStore();
  if (!ctx) {
    throw new Error('Request context is required but was not set');
  }
  return ctx;
}
