/**
 * @jest-environment node
 */
import {
  RADIOLOGIST_PERMISSIONS,
  RADIOLOGY_ADMIN_PERMISSIONS,
  TECHNICIAN_PERMISSIONS,
} from '../../../api/src/modules/radiology-core/radiology-roles';
import { ROLE_TEMPLATES } from '../../../api/src/modules/staff/staff.config';
import { landingPathFor } from '@/lib/auth/landing';
import { radiologyMenuIsFlat, radiologyNavFor, radiologyStartHref } from './radiology-nav';

const ON = ['OPD', 'RADIOLOGY'];
const template = (key: string): readonly string[] =>
  ROLE_TEMPLATES.find((t) => t.key === key)?.permissions ?? [];
const keys = (permissions: readonly string[]) => radiologyNavFor(permissions).map((i) => i.key);

/** Super Admin and Admin hold the hospital settings right; the flat menu is for everyone else. */
const ADMIN = ['hospital.settings.read', ...RADIOLOGY_ADMIN_PERMISSIONS, 'radiology.report.read'];

describe('the sidebar of Radiology: two levels for admins, one for every other role', () => {
  it('Super Admin and Admin keep the two-level menu (hospital menu, then the Radiology menu)', () => {
    expect(radiologyMenuIsFlat(ADMIN)).toBe(false);
  });

  it('the Technician gets one sidebar: Dashboard, Work list, Reports, and starts on the work list', () => {
    expect(radiologyMenuIsFlat(TECHNICIAN_PERMISSIONS)).toBe(true);
    expect(keys(TECHNICIAN_PERMISSIONS)).toEqual(['dashboard', 'worklist', 'reports']);
    expect(radiologyStartHref(TECHNICIAN_PERMISSIONS)).toBe('/app/radiology/worklist');
    expect(landingPathFor(TECHNICIAN_PERMISSIONS, ON)).toBe('/app/radiology/worklist');
  });

  it('the Radiologist gets one sidebar with the same working pages and starts on the work list', () => {
    expect(radiologyMenuIsFlat(RADIOLOGIST_PERMISSIONS)).toBe(true);
    expect(keys(RADIOLOGIST_PERMISSIONS)).toEqual(['dashboard', 'worklist', 'reports']);
    expect(landingPathFor(RADIOLOGIST_PERMISSIONS, ON)).toBe('/app/radiology/worklist');
  });

  it('the Receptionist, the Doctor and the Nurse get no Radiology items: their own flat hospital menu', () => {
    for (const key of ['RECEPTIONIST', 'DOCTOR', 'NURSE']) {
      const permissions = template(key);
      expect(permissions.length).toBeGreaterThan(0);
      expect(keys(permissions)).toEqual([]);
      // no Radiology items means the menu is the ordinary hospital menu and they land on the dashboard
      expect(landingPathFor(permissions, ON)).toBe('/app');
    }
  });
});
