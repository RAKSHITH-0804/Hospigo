import { staffCopy } from '@/config/staff-copy';
import type { ModuleNavConfig } from './types';

export const OPD_MODULE_NAV: Record<string, ModuleNavConfig> = {
  OPD: { label: staffCopy.nav.opdQueue, href: '/app/opd', icon: 'opd' },
};
