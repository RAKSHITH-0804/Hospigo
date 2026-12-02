import { staffCopy } from '@/config/staff-copy';
import type { ModuleNavConfig } from './types';

/** Modules without a file of their own yet. */
export const CORE_MODULE_NAV: Record<string, ModuleNavConfig> = {
  IPD: { label: staffCopy.nav.ipdWards, href: '/app/ipd', icon: 'ipd' },
  LAB: { label: staffCopy.nav.labRadiology, href: '/app/lab', icon: 'lab' },
  ONLINE_BOOKING: { label: staffCopy.nav.onlineBooking, href: '/app/billing', icon: 'booking' },
};
