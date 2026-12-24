/** The activity log: fixed lists and limits in one place (no magic strings in the code that uses them). */

/** The module of a route, by the start of its path (first match wins). Anything else is CORE. */
export const ACTIVITY_MODULE_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ['/pharmacy', 'PHARMACY'],
  ['/radiology', 'RADIOLOGY'],
  ['/opd', 'OPD'],
  ['/ipd', 'IPD'],
  ['/patients', 'PATIENTS'],
  ['/patient', 'PATIENT_APP'],
  ['/doctor-profiles', 'OPD'],
  ['/staff', 'ADMIN'],
  ['/activity', 'ADMIN'],
  ['/roles', 'ADMIN'],
  ['/settings', 'SETTINGS'],
  ['/terminology', 'SETTINGS'],
  ['/print', 'SETTINGS'],
  ['/images', 'SETTINGS'],
  ['/imports', 'IMPORTS'],
  ['/auth', 'AUTH'],
  ['/account', 'ACCOUNT'],
  ['/indigo', 'HQ'],
];
export const ACTIVITY_DEFAULT_MODULE = 'CORE';

/** What the filter drop-downs offer. The database trigger and `actionTypeOf` use the same words. */
export const ACTIVITY_MODULES = [
  'OPD',
  'IPD',
  'PATIENTS',
  'PHARMACY',
  'RADIOLOGY',
  'ADMIN',
  'SETTINGS',
  'IMPORTS',
  'ACCOUNT',
  'AUTH',
  'HQ',
  'CORE',
] as const;
export const ACTIVITY_ACTION_TYPES = [
  'LOGIN',
  'LOGOUT',
  'CREATE',
  'UPDATE',
  'DELETE',
  'UPLOAD',
  'VIEW',
  'PRINT',
  'DOWNLOAD',
  'EXPORT',
  'SECURITY',
  'ACCESS',
  'OTHER',
] as const;
export const ACTIVITY_RESULTS = ['SUCCESS', 'FAILURE'] as const;
export type ActivityActionType = (typeof ACTIVITY_ACTION_TYPES)[number];
export type ActivityResult = (typeof ACTIVITY_RESULTS)[number];
export type ActivitySource = 'EXPLICIT' | 'AUTO' | 'READ' | 'AUTH';

/** A record label is a code (UHID, bill number), never text. The database enforces the same rule. */
export const ACTIVITY_LABEL_PATTERN = /^[A-Za-z0-9/._-]{1,60}$/;

export const ACTIVITY_PAGE = { size: 50, maxSize: 100, searchMax: 80 } as const;

/** Words that name each kind of action in a route or an action name (whole words only; the same lists as the database trigger). */
const TYPE_RULES: ReadonlyArray<readonly [RegExp, ActivityActionType]> = [
  [/(^|[^A-Za-z])(LOGIN|LOGINS)([^A-Za-z]|$)/i, 'LOGIN'],
  [/(^|[^A-Za-z])(LOGOUT|LOGOUTS)([^A-Za-z]|$)/i, 'LOGOUT'],
  [
    /(^|[^A-Za-z])(PASSWORD|PASSWORDS|OTP|TOKEN|TOKENS|ACTIVATE|ACTIVATION|REFRESH)([^A-Za-z]|$)/i,
    'SECURITY',
  ],
  [
    /(^|[^A-Za-z])(ROLE|ROLES|PERMISSION|PERMISSIONS|SCOPE|SUPERADMIN|SUPERADMINS|EMPLOYEE|EMPLOYEES)([^A-Za-z]|$)/i,
    'ACCESS',
  ],
  [/(^|[^A-Za-z])(UPLOAD|UPLOADS|IMPORT|IMPORTS)([^A-Za-z]|$)/i, 'UPLOAD'],
  [/(^|[^A-Za-z])(PRINT|PRINTS)([^A-Za-z]|$)/i, 'PRINT'],
  [/(^|[^A-Za-z])(DOWNLOAD|DOWNLOADS)([^A-Za-z]|$)/i, 'DOWNLOAD'],
  [/(^|[^A-Za-z])(EXPORT|EXPORTS)([^A-Za-z]|$)/i, 'EXPORT'],
  [/(^|[^A-Za-z])(VIEW|OPEN|READ)([^A-Za-z]|$)/i, 'VIEW'],
  [
    /(^|[^A-Za-z])(DELETE|REMOVE|DEACTIVATE|CANCEL|VOID|RETIRE|REJECT|REVERSE)([^A-Za-z]|$)/i,
    'DELETE',
  ],
  [
    /(^|[^A-Za-z])(CREATE|ADD|REGISTER|RECEIVE|ISSUE|BILL|NEW|ONBOARD|START|ORDER|RAISE|SEND|SHARE)([^A-Za-z]|$)/i,
    'CREATE',
  ],
  [
    /(^|[^A-Za-z])(UPDATE|CHANGE|SAVE|SET|EDIT|REPLACE|APPROVE|REACTIVATE|CHOOSE|AMEND|CORRECT|ADJUST|TOGGLE|ENABLE|DISABLE|RESET|SWITCH|MARK|COMPLETE|CLOSE|SUBMIT)([^A-Za-z]|$)/i,
    'UPDATE',
  ],
];

/** The kind of a request: the whole words of its route or action name first, then the HTTP verb. */
export function actionTypeOf(action: string, method?: string): ActivityActionType {
  for (const [pattern, type] of TYPE_RULES) {
    if (pattern.test(action)) {
      return type;
    }
  }
  switch (method) {
    case 'POST':
      return 'CREATE';
    case 'PUT':
    case 'PATCH':
      return 'UPDATE';
    case 'DELETE':
      return 'DELETE';
    default:
      return 'OTHER';
  }
}

export function moduleOfPath(path: string): string {
  for (const [prefix, module] of ACTIVITY_MODULE_PREFIXES) {
    if (path === prefix || path.startsWith(`${prefix}/`)) {
      return module;
    }
  }
  return ACTIVITY_DEFAULT_MODULE;
}
