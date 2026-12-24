import { staffCopy } from '@/config/staff-copy';
import {
  RADIOLOGY_NOT_A_SECTION,
  RADIOLOGY_PERMISSION_PREFIX,
} from '@/config/radiology-permissions';
import type { ModuleNavConfig } from './types';

/** The Radiology home (its sidebar "mode" starts here). */
export const RADIOLOGY_HOME_HREF = '/app/radiology';

/** Navigation of the Radiology module. Add its entries here (and nowhere else). */
export const RADIOLOGY_MODULE_NAV: Record<string, ModuleNavConfig> = {
  RADIOLOGY: {
    label: staffCopy.radiology.nav.title,
    href: RADIOLOGY_HOME_HREF,
    icon: 'radiology',
    permissionPrefix: RADIOLOGY_PERMISSION_PREFIX,
    permissionIgnore: RADIOLOGY_NOT_A_SECTION,
  },
};
