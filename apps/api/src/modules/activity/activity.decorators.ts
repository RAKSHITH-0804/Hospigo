import { SetMetadata } from '@nestjs/common';
import type { ActivityActionType } from './activity.config';

export const AUDIT_READ_KEY = 'activity:read';
export const NOT_SENSITIVE_KEY = 'activity:notSensitive';
export const ACTIVITY_ACTION_KEY = 'activity:action';

export type AuditReadMeta = {
  /** The line's action, for example PATIENT_VIEW. */
  action: string;
  /** What kind of record was opened, for example PATIENT. */
  entityType: string;
  actionType: ActivityActionType;
  /** See AuditRead. */
  ownLine?: boolean;
};

/**
 * Marks a GET that opens sensitive data (a patient record, a scan report, a bill, a prescription, clinical
 * history) or hands out a file (print, download, export). Every success or refusal writes an activity line.
 * The service that loads the record names it with ActivityService.label(uhid or bill number).
 * A feature that writes its own line for the request replaces this one, unless `ownLine` says both are wanted
 * (opening a report from an admission: the report's line and the admission's).
 */
export const AuditRead = (
  action: string,
  entityType: string,
  actionType: ActivityActionType = 'VIEW',
  options: { ownLine?: boolean } = {},
): MethodDecorator & ClassDecorator =>
  SetMetadata(AUDIT_READ_KEY, {
    action,
    entityType,
    actionType,
    ...options,
  } satisfies AuditReadMeta);

/**
 * Declares that a GET reads nothing sensitive (a list of settings, a menu, a count). A test fails for a GET that
 * carries neither this nor @AuditRead, so a new read endpoint cannot be forgotten.
 */
export const NotSensitive = (): MethodDecorator & ClassDecorator =>
  SetMetadata(NOT_SENSITIVE_KEY, true);

/** Names the kind of a write when the words of its route do not say it (for example POST .../approve). */
export const ActivityAction = (type: ActivityActionType): MethodDecorator & ClassDecorator =>
  SetMetadata(ACTIVITY_ACTION_KEY, type);
