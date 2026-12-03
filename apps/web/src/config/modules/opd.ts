import { staffCopy } from '@/config/staff-copy';
import type { ModuleNavConfig } from './types';

/** Every OPD permission code starts with this (the API catalog has the full list). */
export const OPD_PERMISSION_PREFIX = 'opd.';

export const OPD_MODULE_NAV: Record<string, ModuleNavConfig> = {
  OPD: {
    label: staffCopy.nav.opdQueue,
    href: '/app/opd',
    icon: 'opd',
    permissionPrefix: OPD_PERMISSION_PREFIX,
  },
};
