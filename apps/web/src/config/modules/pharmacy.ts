import { staffCopy } from '@/config/staff-copy';
import type { ModuleNavConfig } from './types';

/** Navigation of the Pharmacy module. Add its entries here (and nowhere else). */
export const PHARMACY_MODULE_NAV: Record<string, ModuleNavConfig> = {
  PHARMACY: { label: staffCopy.nav.pharmacy, href: '/app/pharmacy', icon: 'pharmacy' },
};
