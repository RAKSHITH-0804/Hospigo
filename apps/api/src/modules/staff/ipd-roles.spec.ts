import { PERMISSIONS, MODULES } from '../../../prisma/seeds/modules';
import {
  ADMIN_EXCLUDED_PERMISSION_CODES,
  SUPER_ADMIN_EXCLUDED_PERMISSION_CODES,
} from '../../database/system-roles';
import { moduleOfPath } from '../activity/activity.config';
import { FLOOR_PERMISSION_CODES, ROLE_TEMPLATES } from './staff.config';

/** IPD foundations: the permission codes, who starts with which, and the activity log module (no database). */
const ALL_IPD_CODES = [
  'ipd.board.read',
  'ipd.admissions.read',
  'ipd.admissions.create',
  'ipd.beds.allot',
  'ipd.deposits.collect',
  'ipd.refunds.request',
  'ipd.refunds.approve',
  'ipd.discounts.approve',
  'ipd.setup.write',
  'ipd.charges.read',
  'ipd.charges.write',
  'ipd.insurance.manage',
  'ipd.discharge.request',
  'ipd.discharge',
  'ipd.sheets.read',
  'ipd.sheets.write',
  'ipd.sheets.sign',
  'ipd.tally.write',
  'ipd.tally.sign',
  'ipd.orders.raise',
  'ipd.indent.raise',
];

/** Only the Super Admin and Admin roles start with these, and they must be held to be given. */
const APPROVAL_AND_SETUP = ['ipd.refunds.approve', 'ipd.discounts.approve', 'ipd.setup.write'];

/** Not on the floor: it can only be given by someone who holds it (OPD has nothing like it). */
const NOT_ON_FLOOR = [...APPROVAL_AND_SETUP, 'ipd.discharge', 'ipd.charges.write'];

const BY_TEMPLATE: Record<string, readonly string[]> = {
  RECEPTIONIST: [
    'ipd.board.read',
    'ipd.admissions.read',
    'ipd.admissions.create',
    'ipd.beds.allot',
    'ipd.deposits.collect',
    'ipd.refunds.request',
    'ipd.charges.read',
    'ipd.charges.write',
    'ipd.insurance.manage',
    'ipd.discharge.request',
  ],
  NURSE: [
    'ipd.board.read',
    'ipd.admissions.read',
    'ipd.sheets.read',
    'ipd.sheets.write',
    'ipd.tally.write',
    'ipd.orders.raise',
    'ipd.indent.raise',
    'ipd.discharge.request',
  ],
  DOCTOR: [
    'ipd.admissions.read',
    'ipd.sheets.read',
    'ipd.sheets.write',
    'ipd.sheets.sign',
    'ipd.tally.sign',
    'ipd.orders.raise',
    'ipd.discharge',
  ],
  VISITING_DOCTOR: ['ipd.tally.sign'],
};

const isIpd = (code: string) => code.startsWith('ipd.');
const sorted = (list: readonly string[]) => [...list].sort();

describe('IPD permission catalog and starting sets', () => {
  it('has exactly the 21 codes, each once and with a plain description', () => {
    const rows = PERMISSIONS.filter((p) => isIpd(p.code));
    expect(sorted(rows.map((p) => p.code))).toEqual(sorted(ALL_IPD_CODES));
    for (const p of rows) {
      expect(p.description.trim().length).toBeGreaterThan(5);
      expect(p.description).not.toMatch(/\b(demo|mock|test|seed|sample)\b/i);
    }
  });

  it('the Inpatient module is in the catalog once, and no OT or Emergency module was added', () => {
    const codes = MODULES.map((m) => m.code as string);
    expect(codes.filter((c) => c === 'IPD')).toHaveLength(1);
    expect(codes).not.toContain('OT');
    expect(codes).not.toContain('EMERGENCY');
  });

  it('the Receptionist, Nurse and Doctor starting sets hold exactly their codes; no other role holds one', () => {
    for (const t of ROLE_TEMPLATES) {
      expect([t.key, sorted(t.permissions.filter(isIpd))]).toEqual([
        t.key,
        sorted(BY_TEMPLATE[t.key] ?? []),
      ]);
    }
    for (const key of Object.keys(BY_TEMPLATE)) {
      expect(ROLE_TEMPLATES.map((t) => t.key)).toContain(key);
    }
  });

  it('Super Admin and Admin are held back from none of them: neither exclusion list has an IPD code', () => {
    for (const code of [
      ...ADMIN_EXCLUDED_PERMISSION_CODES,
      ...SUPER_ADMIN_EXCLUDED_PERMISSION_CODES,
    ]) {
      expect(isIpd(code)).toBe(false);
    }
  });

  it('the daily-work codes are on the floor; discharge, approval and set-up codes are not', () => {
    expect(sorted(FLOOR_PERMISSION_CODES.filter(isIpd))).toEqual(
      sorted(ALL_IPD_CODES.filter((c) => !NOT_ON_FLOOR.includes(c))),
    );
    // no ready-made role starts with an approval or set-up code. Off the floor in a ready-made role: the
    // doctor's discharge and the receptionist's adding of charges
    for (const [key, codes] of Object.entries(BY_TEMPLATE)) {
      expect(codes.filter((c) => APPROVAL_AND_SETUP.includes(c))).toEqual([]);
      expect(codes.filter((c) => !FLOOR_PERMISSION_CODES.includes(c))).toEqual(
        key === 'DOCTOR' ? ['ipd.discharge'] : key === 'RECEPTIONIST' ? ['ipd.charges.write'] : [],
      );
    }
  });
});

describe('Activity log module of the Inpatient routes', () => {
  it('files /ipd under IPD the way /opd is filed under OPD, and only the whole path segment', () => {
    expect(moduleOfPath('/ipd')).toBe('IPD');
    expect(moduleOfPath('/ipd/admissions/abc')).toBe('IPD');
    expect(moduleOfPath('/opd/visits')).toBe('OPD');
    expect(moduleOfPath('/ipdx')).toBe('CORE');
  });
});
