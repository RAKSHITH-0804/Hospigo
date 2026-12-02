import { staffCopy } from '@/config/staff-copy';
import type { ModuleNavConfig } from './types';

/** Navigation of the Radiology module. Add its entries here (and nowhere else). */
export const RADIOLOGY_MODULE_NAV: Record<string, ModuleNavConfig> = {
  RADIOLOGY: { label: staffCopy.nav.labRadiology, href: '/app/lab', icon: 'lab' },
};
